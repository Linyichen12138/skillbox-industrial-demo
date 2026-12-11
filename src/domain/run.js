import { BODY_MODELS, SKILLS } from '../data/catalog.js'
import { checkBatteryGate, hasActiveRun, SAFETY_LIMITS } from './preflight.js'
import { recheckFlashJob } from './flash.js'

export const SITE_EXCEPTIONS = {
  wait_table: {
    code: '0x8F27', title: '放箱桌占满', image: 'assets/pov/E01.webp',
    message: '放箱桌上有旧箱子，请拿走后机器人自动继续'
  },
  wait_human: {
    code: '0x8F19', title: '通道有人', message: '通道检测到人员，已原地礼让，离开后自动继续'
  }
}

export function makeRun(id, snapshot, now) {
  return {
    id, robotId: snapshot.robotId, skillId: snapshot.skillId, snapshot, status: 'running',
    stageIndex: 0, stageId: SKILLS[snapshot.skillId].stages[0].id, tripSeq: 1,
    startedAt: now, tripStartedAt: now, holdingLoad: false, lowBatteryFinish: false
  }
}

function putRun(state, run) {
  return { ...state, runs: { ...state.runs, [run.robotId]: run } }
}

export function startRun(state, robotId, now = Date.now()) {
  const job = state.flashJobs[robotId]
  if (job?.status !== 'flash_ready') return state
  const checked = recheckFlashJob(state, robotId)
  if (checked !== state) return checked
  const seq = state.nextRunSeq
  return {
    ...putRun(state, makeRun('run-' + seq, job.snapshot, now)),
    nextRunSeq: seq + 1, flashJobs: { ...state.flashJobs, [robotId]: { ...job, status: 'activated' } }
  }
}

function record(state, run, type, now, extra = {}) {
  if (state.events.some(event => event.type === type && event.runId === run.id && event.tripSeq === run.tripSeq)) return state
  return { ...state, events: [...state.events, { type, runId: run.id, robotId: run.robotId, tripSeq: run.tripSeq, at: now, ...extra }] }
}

function dock(state, run) {
  const robot = state.robots[run.robotId]
  const model = BODY_MODELS[robot.modelId]
  const batteryPacks = Object.fromEntries(Object.entries(robot.batteryPacks).map(([key, pack]) => [key, { ...pack, charging: true }]))
  return {
    ...putRun(state, { ...run, status: 'charging', holdingLoad: false }),
    robots: { ...state.robots, [robot.id]: {
      ...robot, charging: true, batteryPacks, stationId: model.defaultStationId, zoneId: model.defaultZoneId
    } }
  }
}

export function recoverCharging(state, robotId) {
  const robot = state.robots[robotId]
  if (!robot || BODY_MODELS[robot.modelId].mobility !== 'mobile') return state
  const batteryPacks = Object.fromEntries(Object.entries(robot.batteryPacks).map(([key, pack]) =>
    [key, { ...pack, pct: 86, charging: false }]
  ))
  const robots = { ...state.robots, [robotId]: { ...robot, batteryPacks, charging: false } }
  if (state.runs[robotId]?.status !== 'charging') return { ...state, robots }
  const runs = { ...state.runs }
  delete runs[robotId]
  return { ...state, robots, runs }
}

export function applyPowerChange(state, robotId) {
  const run = state.runs[robotId]
  if (!hasActiveRun(run) || run.skillId !== 'box_transfer' || !['running', 'wait_table', 'wait_human', 'return_running', 'return_done'].includes(run.status)) return state
  const { minPct } = checkBatteryGate(state.robots[robotId])
  if (minPct === null || minPct >= SAFETY_LIMITS.minBatteryPct) return state
  if (run.holdingLoad || run.stageId === 'place_done' && run.status === 'running') {
    return run.lowBatteryFinish ? state : putRun(state, { ...run, lowBatteryFinish: true })
  }
  return dock(state, run)
}

function confirmDelivery(state, run, now) {
  if (run.status !== 'running' || run.skillId !== 'box_transfer' || run.stageId !== 'place_done') return state
  const next = record(state, run, 'DELIVERY_CONFIRMED', now, { cycleSec: Math.max(0, now - run.tripStartedAt) / 1000 })
  const delivered = { ...run, holdingLoad: false }
  if (run.lowBatteryFinish) return dock(next, delivered)
  return putRun(next, { ...delivered, status: 'return_running' })
}

const completionEvents = {
  phone_sort: 'PHONE_SORTED', line_feed: 'TRAY_FED', test_load: 'TEST_COMPLETED', batch_scan: 'SCAN_PASSED'
}

function advance(state, run, now) {
  if (run.status === 'return_running') {
    const returned = record(state, run, 'RETURN_SUCCEEDED', now)
    return putRun(returned, { ...run, status: 'return_done' })
  }
  if (run.status === 'return_done' && run.tripSeq < run.snapshot.params.tripCount) {
    if (!checkBatteryGate(state.robots[run.robotId]).ok || run.lowBatteryFinish) return state
    const nextTrip = makeRun(run.id, run.snapshot, now)
    return putRun(state, { ...nextTrip, startedAt: run.startedAt, tripSeq: run.tripSeq + 1 })
  }
  if (run.status !== 'running') return state
  const skill = SKILLS[run.skillId]
  const nextStage = skill.stages[run.stageIndex + 1]
  if (nextStage) {
    return putRun(state, {
      ...run, stageIndex: run.stageIndex + 1, stageId: nextStage.id,
      holdingLoad: run.skillId === 'box_transfer' && nextStage.id !== 'place_done'
    })
  }
  // P04 是确认工位。播放结束、定时器和重复推进均停留于此。
  if (run.skillId === 'box_transfer') return state
  const next = record(state, run, completionEvents[run.skillId], now)
  if (run.skillId === 'line_feed' && run.snapshot.params.collectEmptyTray && run.stageId !== 'collect_tray') {
    return putRun(next, { ...run, stageId: 'collect_tray' })
  }
  return putRun(next, { ...run, status: 'completed' })
}

export function transitionRun(state, robotId, action, now = Date.now()) {
  const run = state.runs[robotId]
  if (!run || action.runId !== undefined && action.runId !== run.id ||
      action.tripSeq !== undefined && action.tripSeq !== run.tripSeq) return state
  switch (action.type) {
    case 'ADVANCE_STAGE':
      return advance(state, run, now)
    case 'DELIVERY_CONFIRMED':
      if (action.runId === undefined || action.tripSeq === undefined) return state
      return confirmDelivery(state, run, now)
    case 'CONFIRM_DELIVERY':
      return confirmDelivery(state, run, now)
    case 'INJECT_TABLE_OCCUPIED':
      if (run.status === 'running' && run.skillId === 'box_transfer' && run.stageId === 'place_approach') {
        return putRun(state, { ...run, status: 'wait_table' })
      }
      break
    case 'CLEAR_TABLE_OCCUPIED':
      if (run.status === 'wait_table') return putRun(state, { ...run, status: 'running' })
      break
    case 'INJECT_CORRIDOR_HUMAN':
      if (run.status === 'running' && run.stageId === 'corridor') return putRun(state, { ...run, status: 'wait_human' })
      break
    case 'CLEAR_CORRIDOR_HUMAN':
      if (run.status === 'wait_human') return putRun(state, { ...run, status: 'running' })
      break
    case 'INJECT_RETURN_FAULT':
      if (run.status === 'return_running') {
        return putRun(record(state, run, 'RETURN_FAILED', now), { ...run, status: 'return_fault' })
      }
      break
    case 'RETRY_RETURN':
      if (run.status === 'return_fault') return putRun(state, { ...run, status: 'return_running' })
      break
  }
  return state
}
