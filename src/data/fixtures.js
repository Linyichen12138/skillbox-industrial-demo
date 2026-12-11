import { BODY_MODELS, SKILLS } from './catalog.js'
import { STATIONS } from './factory.js'
import { BATTERY_PACK_KEYS } from '../domain/preflight.js'
import { makeSnapshot } from '../domain/flash.js'
import { makeRun } from '../domain/run.js'
import { lookupNameplate } from '../domain/identity.js'

export function createRobot(id, bodySn, hardwareBoxId, zoneId) {
  const modelId = lookupNameplate(bodySn)
  const model = BODY_MODELS[modelId]
  const packKeys = BATTERY_PACK_KEYS[modelId] ?? []
  const stationId = !zoneId || zoneId === model.defaultZoneId ? model.defaultStationId : null
  return {
    id, modelId, name: id.slice(1) + '号' + model.shortName, bodySn, hardwareBoxId, bindingVersion: 1,
    zoneId: zoneId ?? model.defaultZoneId, stationId, online: true, boxOnline: true, charging: false,
    batteryPacks: Object.fromEntries(packKeys.map((key, i) => [key, { pct: 86 - i * 3, charging: false }]))
  }
}

export function createDraft(robot, skillId = BODY_MODELS[robot.modelId].allowedSkills[0], rev = 1) {
  return { rev, skillId, params: SKILLS[skillId].defaultParams(robot) }
}

export function createInitialState(now = Date.now()) {
  const state = {
    page: '01', selectedRobotId: 'r1', monitorRobotId: 'r1', roleView: 'worker', devicesView: 'map',
    robots: {}, drafts: {}, stations: structuredClone(STATIONS), flashJobs: {}, runs: {}, events: [],
    nextRunSeq: 1, nextFlashSeq: 1, lastBindResult: null
  }
  const bodySns = ['FMC3-2026-01', 'IND-SORT-02', 'IND-FEED-03', 'IND-TEST-04']
  bodySns.forEach((sn, i) => {
    const robot = createRobot('r' + (i + 1), sn, 'SB-IND-00' + (i + 1))
    const draft = createDraft(robot)
    state.robots[robot.id] = robot
    state.drafts[robot.id] = draft
    const skill = SKILLS[draft.skillId]
    const snapshot = makeSnapshot(state, robot, skill, draft.params, now)
    const run = makeRun('initial-' + robot.id, snapshot, now)
    // 交班时 1 号已完成上一趟，本班指标从空事件簿起算。
    const stageIndex = [3, 0, 1, 0][i]
    state.runs[robot.id] = { ...run, stageIndex, stageId: skill.stages[stageIndex].id, status: i === 0 ? 'return_done' : 'running' }
  })
  return state
}
