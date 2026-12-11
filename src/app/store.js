import { createDraft, createInitialState, createRobot } from '../data/fixtures.js'
import { QUICK_PRESETS, SKILLS } from '../data/catalog.js'
import { MAP_VERSION, STATIONS } from '../data/factory.js'
import { validateBindSubmission } from '../domain/identity.js'
import { sanitizeParams } from '../domain/preflight.js'
import { createFlashJob, stepFlashJob } from '../domain/flash.js'
import { applyPowerChange, recoverCharging, startRun, transitionRun } from '../domain/run.js'

function editDraft(state, id, skillId, patch, replace = false) {
  const current = state.drafts[id]
  if (!current || !Object.hasOwn(SKILLS, skillId)) return state
  const base = replace || current.skillId !== skillId ? SKILLS[skillId].defaultParams(state.robots[id]) : current.params
  const params = { ...base, ...patch }
  for (const field of SKILLS[skillId].fields) {
    if (field.visibleWhen && params[field.visibleWhen] && !Object.hasOwn(params, field.key)) {
      params[field.key] = field.options[0].value
    }
  }
  const draft = { skillId, params: sanitizeParams(skillId, params), rev: current.rev + 1 }
  return { ...state, drafts: { ...state.drafts, [id]: draft } }
}

function setPack(state, id, key, patch) {
  const robot = state.robots[id]
  if (!robot || !Object.hasOwn(robot.batteryPacks, key)) return state
  const batteryPacks = { ...robot.batteryPacks, [key]: { ...robot.batteryPacks[key], ...patch } }
  const charging = Object.values(batteryPacks).some(pack => pack.charging)
  return applyPowerChange({ ...state, robots: { ...state.robots, [id]: { ...robot, batteryPacks, charging } } }, id)
}

function calibrate(state, id, calibrated) {
  if (!Object.hasOwn(state.stations, id)) return state
  const station = { ...state.stations[id], calibrated, mapVersion: MAP_VERSION, calibVersion: state.stations[id].calibVersion + 1 }
  if (calibrated) delete station.uncalibratedReason
  return { ...state, stations: { ...state.stations, [id]: station } }
}

function applyU03(state) {
  const id = 'r1'
  const station = STATIONS.buffer_table_2
  const next = {
    ...state, page: '02', selectedRobotId: id,
    stations: { ...state.stations, [station.id]: { ...station, calibVersion: state.stations[station.id].calibVersion + 1 } }
  }
  return editDraft(setPack(next, id, 'left', { pct: 18, charging: false }), id, 'box_transfer', { targetStationId: station.id }, true)
}

function bindRobot(state, submission) {
  const result = validateBindSubmission(state, submission)
  if (result.status !== 'ok') return { ...state, lastBindResult: result }
  const id = 'r' + (Math.max(0, ...Object.keys(state.robots).map(key => Number(key.slice(1)))) + 1)
  const robot = createRobot(id, result.bodySn, result.hardwareBoxId, result.zoneId)
  return {
    ...state, robots: { ...state.robots, [id]: robot }, drafts: { ...state.drafts, [id]: createDraft(robot) },
    lastBindResult: { ...result, robotId: id }
  }
}

const commandSkills = [
  ['batch_scan', /扫码|核对.*批次|批次.*核对/],
  ['phone_sort', /分拣装箱|手机.*装箱/],
  ['line_feed', /补料|供料|物料补给/],
  ['test_load', /检测.*上下料|测试.*上下料/],
  ['box_transfer', /搬箱|搬运|满箱|成品箱|放箱台/]
]

const negation = /(?:不(?:要|用|必|需(?:要)?)?|无需|别|勿|禁止)\s*(?:(?:再|返程|回程|顺路|顺便)\s*)*/
const commandOptions = {
  box_transfer: { key: 'returnEmptyBox', phrase: /(?:携带|带(?:上|回)?)\s*空箱/ },
  line_feed: { key: 'collectEmptyTray', phrase: /(?:回收|收(?:回|取)?)\s*空(?:料)?盘/ }
}

function applyCommand(state, id, action) {
  if (action.skillId) return editDraft(state, id, action.skillId, action.params, true)
  const text = action.text?.trim()
  if (!text) return state
  const preset = QUICK_PRESETS[state.robots[id]?.modelId]?.find(item => item.label === text)
  if (preset) return editDraft(state, id, preset.skillId, preset.params, true)
  const requestedSkill = commandSkills.find(([, pattern]) => pattern.test(text))?.[0]
  const skillId = requestedSkill ?? state.drafts[id]?.skillId
  const option = commandOptions[skillId]
  const params = {}
  if (option) {
    const denied = new RegExp(negation.source + option.phrase.source)
    if (denied.test(text)) params[option.key] = false
    else if (option.phrase.test(text)) params[option.key] = true
  }
  if (!requestedSkill) {
    return option && option.key in params ? editDraft(state, id, skillId, params) : state
  }
  if (skillId === 'box_transfer') {
    if (/[2二两]\s*号放箱台/.test(text)) params.targetStationId = 'buffer_table_2'
    const trips = text.match(/([+-]?\d+(?:\.\d+)?)\s*趟/)
    if (trips) {
      const n = Number(trips[1])
      if (!Number.isSafeInteger(n) || n <= 0) return state
      params.tripCount = n
    }
  }
  return editDraft(state, id, skillId, params, true)
}

function reduce(state, action) {
  const id = action.robotId ?? state.selectedRobotId
  const monitorId = action.robotId ?? state.monitorRobotId
  switch (action.type) {
    case 'NAVIGATE':
      return { ...state, page: action.page }
    case 'SELECT_ROBOT':
      return Object.hasOwn(state.robots, id) ? { ...state, selectedRobotId: id } : state
    case 'SELECT_MONITOR_ROBOT':
      return Object.hasOwn(state.robots, monitorId) ? { ...state, monitorRobotId: monitorId } : state
    case 'SET_ROLE_VIEW':
      return { ...state, roleView: action.roleView }
    case 'SET_DEVICES_VIEW':
      return { ...state, devicesView: action.devicesView }
    case 'UPDATE_DRAFT':
      return editDraft(state, id, state.drafts[id]?.skillId, action.params)
    case 'SELECT_SKILL':
      if (state.drafts[id]?.skillId === action.skillId && !action.reset) return state
      return editDraft(state, id, action.skillId, {}, true)
    case 'APPLY_QUICK_PRESET': {
      const preset = QUICK_PRESETS[state.robots[id]?.modelId]?.find(item => item.id === action.presetId)
      return preset ? editDraft(state, id, preset.skillId, preset.params, true) : state
    }
    case 'APPLY_NATURAL_COMMAND':
      return applyCommand(state, id, action)
    case 'APPLY_U03_BLOCK_DEMO':
      return applyU03(state)
    case 'FIX_U03_BATTERY':
      return setPack(state, 'r1', 'left', { pct: 86, charging: false })
    case 'RECOVER_CHARGING':
      return recoverCharging(state, action.robotId || state.monitorRobotId || 'r1')
    case 'FIX_U03_STATION':
      return calibrate(state, 'buffer_table_2', true)
    case 'SET_BATTERY_PACK': {
      const patch = {}
      if ('pct' in action) patch.pct = action.pct
      if ('charging' in action) patch.charging = action.charging
      return setPack(state, id, action.pack, patch)
    }
    case 'CALIBRATE_STATION':
      return calibrate(state, action.stationId, action.calibrated ?? true)
    case 'START_FLASH':
      return createFlashJob(state, id, action.draftRev, action.now)
    case 'ADVANCE_FLASH':
      if (action.jobId && action.jobId !== state.flashJobs[id]?.id) return state
      return stepFlashJob(state, id)
    case 'COMPLETE_FLASH_TO_RUN':
    case 'START_RUN': {
      if (action.jobId && action.jobId !== state.flashJobs[id]?.id) return state
      const next = startRun(state, id, action.now)
      return next.runs !== state.runs && action.type === 'COMPLETE_FLASH_TO_RUN'
        ? { ...next, page: '04', monitorRobotId: id } : next
    }
    case 'INJECT_MIDTRIP_LOW_BATTERY': {
      const run = state.runs[monitorId]
      return run?.holdingLoad ? setPack(state, monitorId, 'left', { pct: 18 }) : state
    }
    case 'BIND_NEW_DEVICE':
      return bindRobot(state, action)
    case 'RESET_DEMO':
      return createInitialState(action.now)
    default:
      return transitionRun(state, monitorId, action, action.now)
  }
}

export function createStore(initialState = createInitialState()) {
  let state = initialState
  const listeners = new Set()
  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    dispatch(action) {
      const next = reduce(state, action)
      if (next !== state) {
        state = next
        for (const fn of [...listeners]) fn(state, action)
      }
      return state
    }
  }
}
