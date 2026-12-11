import { BODY_MODELS, SKILLS } from '../data/catalog.js'
import { MAP_IMAGE, MAP_VERSION, MAP_VIEWBOX, ROUTES, ZONES } from '../data/factory.js'
import { VIDEO_MANIFEST } from '../data/video-manifest.js'
import { assessDraft, checkBatteryGate, SAFETY_LIMITS } from '../domain/preflight.js'
import { SITE_EXCEPTIONS } from '../domain/run.js'
import { computeMetrics } from '../domain/metrics.js'

function describeRun(state, robot, run) {
  const stationPos = id => state.stations[id]?.pos
  const home = stationPos(robot.stationId) ?? ZONES.find(zone => zone.id === robot.zoneId)?.labelPos
  if (!run) {
    const standbyImg = robot.modelId === 'model_box_handler' ? 'assets/box/H02.webp' : BODY_MODELS[robot.modelId].idleImage
    return { label: '待命', mapPos: home, povImage: standbyImg }
  }
  const skill = SKILLS[run.skillId]
  const { params } = run.snapshot
  const stage = { ...skill.stages[run.stageIndex] }
  if (stage.id === 'pick' || run.skillId === 'batch_scan') stage.mapPos = stationPos(params.sourceStationId)
  if (stage.id.startsWith('place_')) stage.mapPos = stationPos(params.targetStationId)
  if (stage.id === 'scan' && robot.modelId === 'model_test_loader') {
    stage.povImage = 'assets/pov/P10.webp'
    stage.endImage = 'assets/pov/P10.webp'
  }
  if (run.stageId === 'collect_tray') {
    stage.label = '回收组装线空料盘'
    stage.mapPos = stationPos(params.emptyTrayStationId)
  }
  const exception = SITE_EXCEPTIONS[run.status]
  if (exception) return { ...stage, label: exception.title, povImage: exception.image ?? stage.povImage, videoKey: null }
  switch (run.status) {
    case 'charging':
      return { ...stage, label: '已停靠充电待命', mapPos: home, povImage: 'assets/box/H02.webp', videoKey: null }
    case 'return_running':
    case 'return_fault':
      return {
        ...stage, label: run.status === 'return_fault' ? '返程异常' : params.returnEmptyBox ? '返程补给空箱' : '空手返程',
        mapPos: { x: stage.mapPos.x, y: 390 }, povImage: SKILLS.box_transfer.stages[1].povImage, videoKey: null
      }
    case 'return_done':
      return {
        ...stage, label: '返程完成', mapPos: stationPos(params.returnEmptyBox ? params.emptyDropStationId : params.sourceStationId),
        povImage: SKILLS.box_transfer.stages.at(-1).endImage, videoKey: null
      }
    case 'completed':
      return { ...stage, label: '作业完成', povImage: stage.endImage, videoKey: null }
    default:
      return stage
  }
}

export function selectRobotSummary(state, robotId = state.selectedRobotId) {
  const robot = state.robots[robotId]
  if (!robot) return null
  const model = BODY_MODELS[robot.modelId]
  const run = state.runs[robotId] ?? null
  const draft = state.drafts[robotId]
  const power = checkBatteryGate(robot)
  const stage = describeRun(state, robot, run)
  const pos = stage.mapPos
  const zone = ZONES.find(({ box }) => pos && pos.x >= box.x && pos.x <= box.x + box.w && pos.y >= box.y && pos.y <= box.y + box.h)
  const danger = !power.ok || run?.lowBatteryFinish || run?.status === 'return_fault' || !robot.boxOnline || !robot.online
  const tone = danger ? 'danger' : SITE_EXCEPTIONS[run?.status] ? 'warn' : 'ok'
  return {
    ...robot, robot, model, draft, skill: SKILLS[draft.skillId], run, stage, power, zone, pos,
    shortLabel: robot.id.slice(1) + '号机', status: run?.status ?? 'idle', statusShort: stage.label,
    tone, flashJob: state.flashJobs[robotId] ?? null
  }
}

export const selectAllRobots = state => Object.keys(state.robots).map(id => selectRobotSummary(state, id))
export const selectAssessment = (state, robotId = state.selectedRobotId) => assessDraft(state, robotId)
export const selectShiftMetrics = computeMetrics

function carrierRoute(state, summary) {
  const run = summary.run
  const params = run?.snapshot.params ?? summary.draft.params
  const source = state.stations[params.sourceStationId]?.pos
  const target = state.stations[params.targetStationId]?.pos
  if (!source || !target) return null
  const returning = run?.status.startsWith('return_')
  if (!returning) return { ...ROUTES.r1_pack_to_buffer, waypoints: [source, { x: source.x, y: 390 }, { x: target.x, y: 390 }, target] }
  if (params.returnEmptyBox) {
    const route = ROUTES.r1_return_empty
    return { ...route, waypoints: [target, { x: target.x, y: 390 }, ...route.waypoints.slice(2)] }
  }
  return { ...ROUTES.r1_return_empty, name: '空手返程', waypoints: [target, { x: target.x, y: 390 }, { x: source.x, y: 390 }, source] }
}

export function selectFloorplanData(state) {
  const selectedRobotId = state.page === '04' ? state.monitorRobotId : state.selectedRobotId
  const summaries = selectAllRobots(state)
  const routes = []
  for (const summary of summaries) {
    const route = summary.modelId === 'model_box_handler' ? carrierRoute(state, summary)
      : summary.modelId === 'model_line_feeder' ? ROUTES.r3_prep_to_assembly : null
    if (route) routes.push({ ...route, robotId: summary.id, active: selectedRobotId === summary.id })
  }
  return {
    mapImage: MAP_IMAGE, viewBox: MAP_VIEWBOX, mapVersion: MAP_VERSION, zones: ZONES,
    routes, selectedRobotId, stations: state.stations,
    pins: summaries.map(({ id, name, shortLabel, statusShort, pos, tone }) => ({ robotId: id, name, shortLabel, statusShort, pos, tone }))
  }
}

export function selectMonitorData(state, robotId = state.monitorRobotId) {
  const summary = selectRobotSummary(state, robotId)
  if (!summary) return null
  const { run, stage } = summary
  const exception = SITE_EXCEPTIONS[run?.status]
  const lowBattery = run?.lowBatteryFinish
  const alertBanner = exception?.message ?? (lowBattery ? run.status === 'charging'
    ? '满箱已交付，机器人已停靠充电' : '电量低于 ' + SAFETY_LIMITS.minBatteryPct + '%，本箱放稳交付后停靠充电' : '')
  const media = {
    imageSrc: stage.povImage, endImage: stage.endImage ?? stage.povImage, videoSrc: VIDEO_MANIFEST[stage.videoKey] ?? null,
    playbackKey: run ? [run.id, run.tripSeq, run.stageId, run.status].join('/') : robotId,
    isException: !!exception, isFinalHold: run?.stageId === 'place_done' && run.status === 'running',
    alertCode: exception?.code, alertTitle: exception?.title ?? (lowBattery ? '低电量预警' : ''),
    alertTone: lowBattery ? 'danger' : 'warn', alertBanner,
    clearLabel: run?.status === 'wait_table' ? '旧箱已拿走' : '人员已离开'
  }
  return { ...summary, summary, run, skill: run ? SKILLS[run.skillId] : null, media, roleView: state.roleView, metrics: selectShiftMetrics(state) }
}
