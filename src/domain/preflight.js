import { BODY_MODELS, SKILLS, CAPABILITY_MATRIX } from '../data/catalog.js'
import { MAP_VERSION } from '../data/factory.js'
import { lookupNameplate, validateEntityId } from './identity.js'

export const SAFETY_LIMITS = Object.freeze({ carrySpeedMax: 0.40, emptySpeedMax: 0.60, minBatteryPct: 20 })

export function sanitizeParams(skillId, params = {}) {
  const result = { ...params }
  if (skillId === 'box_transfer' && !result.returnEmptyBox) {
    delete result.emptyPickupStationId
    delete result.emptyDropStationId
  }
  if (skillId === 'line_feed' && !result.collectEmptyTray) delete result.emptyTrayStationId
  for (const field of SKILLS[skillId]?.fields || []) {
    const value = result[field.key]
    if (field.type === 'number' && typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
      result[field.key] = Number(value)
    }
  }
  return result
}

export const BATTERY_PACK_KEYS = {
  model_box_handler: ['main', 'left', 'right'],
  model_line_feeder: ['main', 'aux']
}

export function checkBatteryGate(robot) {
  if (!robot || !Object.hasOwn(BODY_MODELS, robot.modelId)) return { ok: false, minPct: null, reason: '未识别本体机型' }
  if (BODY_MODELS[robot.modelId].mobility === 'fixed') {
    const ok = robot.online === true
    return { ok, minPct: null, reason: ok ? '' : '固定工位市电离线' }
  }
  const packs = BATTERY_PACK_KEYS[robot.modelId].map(key => robot.batteryPacks?.[key])
  if (packs.some(pack => !Number.isFinite(pack?.pct) || pack.pct < 0 || pack.pct > 100)) {
    return { ok: false, minPct: null, reason: '电池包缺失或电量读数无效' }
  }
  const minPct = Math.min(...packs.map(pack => pack.pct))
  if (robot.charging || packs.some(pack => pack.charging !== false)) {
    return { ok: false, minPct, reason: '电池包正在充电或充电状态未知' }
  }
  const ok = minPct >= SAFETY_LIMITS.minBatteryPct
  return { ok, minPct, reason: ok ? '' : '最低电池包电量 ' + minPct + '%，低于 ' + SAFETY_LIMITS.minBatteryPct + '%' }
}

export function hasActiveRun(run) {
  if (run?.status === 'return_done') return run.tripSeq < run.snapshot.params.tripCount
  return !!run && !['completed', 'charging'].includes(run.status)
}

export function stationFields(skill, params) {
  return skill.fields.filter(field => field.type === 'select' && (!field.visibleWhen || params[field.visibleWhen]))
}

function stationProblem(state, model, skill, params, field) {
  const stationId = params[field.key]
  const station = Object.hasOwn(state.stations, stationId) && state.stations[stationId]
  if (!station) return field.label + '不存在'
  if (station.mapVersion !== MAP_VERSION) return station.name + '地图版本不匹配'
  if (station.calibrated !== true) return station.uncalibratedReason || station.name + '尚未标定'
  if (!field.options.some(option => option.value === stationId)) return station.name + '不适用于' + field.label
  if (skill.id === 'batch_scan' && stationId !== model?.defaultStationId) return '请使用本机所在的扫码工位'
  return ''
}

export function assessDraft(state, robotId, draftOverride) {
  const robot = state.robots[robotId]
  const model = robot && BODY_MODELS[robot.modelId]
  const draft = draftOverride ?? state.drafts[robotId]
  const skill = draft && Object.hasOwn(SKILLS, draft.skillId) ? SKILLS[draft.skillId] : null
  const params = sanitizeParams(skill?.id, draft?.params)
  const checks = []
  function check(id, label, ok, reason) {
    checks.push({ id, label, ok: Boolean(ok), reason: ok ? '' : reason })
  }
  const cell = model && skill && CAPABILITY_MATRIX[model.id]?.[skill.id]
  const capabilityAllowed = cell?.allowed === true
  check('capability', '本体能力', capabilityAllowed, cell?.reason || '机型或技能未识别')
  const recognized = model && lookupNameplate(robot.bodySn) === model.id
  check('binding', '铭牌与外挂盒绑定', recognized && robot.bindingVersion > 0, '本体铭牌或外挂盒绑定无效')
  const box = validateEntityId('hardwareBoxId', robot?.hardwareBoxId)
  check('hardwareBoxId', '外挂盒编号', box.ok, box.reason)
  if ('hardwareBoxId' in params) {
    const requested = validateEntityId('hardwareBoxId', params.hardwareBoxId)
    check('draftBox', '草稿目标外挂盒', requested.ok && requested.value === box.value,
      requested.reason || '草稿目标外挂盒与当前绑定不一致')
  }
  check('online', '本体与外挂盒在线', robot?.online === true && robot.boxOnline === true, '本体或外挂盒离线')
  const power = checkBatteryGate(robot)
  check('power', '供电与电量', power.ok, power.reason)
  if (skill) {
    for (const field of stationFields(skill, params)) {
      const reason = stationProblem(state, model, skill, params, field)
      check(field.key, field.label, !reason, reason)
    }
    for (const kind of ['batchId', 'toteId', 'samplePhoneId']) {
      if (kind in params || skill.fields.some(field => field.key === kind)) {
        const result = validateEntityId(kind, params[kind])
        check(kind, '业务编号', result.ok, result.reason)
        if (result.ok) params[kind] = result.value
      }
    }
    if (skill.id === 'box_transfer') {
      for (const [key, label, limit] of [
        ['carrySpeed', '抱箱速度', SAFETY_LIMITS.carrySpeedMax],
        ['emptySpeed', '空载速度', SAFETY_LIMITS.emptySpeedMax]
      ]) {
        const value = params[key]
        check(key, label, Number.isFinite(value) && value > 0 && value <= limit,
          label + '须大于 0 且不超过 ' + limit.toFixed(2) + ' m/s')
      }
      check('tripCount', '搬运趟数', Number.isSafeInteger(params.tripCount) && params.tripCount > 0, '搬运趟数须为正整数')
    }
  }
  const usesDevice = job => job.snapshot.robotId === robotId || job.snapshot.hardwareBoxId === robot?.hardwareBoxId
  const flashing = Object.values(state.flashJobs).some(job => ['flashing', 'flash_ready'].includes(job?.status) && usesDevice(job))
  const running = Object.values(state.runs).some(run => hasActiveRun(run) && usesDevice(run))
  check('flashConflict', '外挂盒可刷入', !flashing, '该外挂盒已有刷入单')
  check('runConflict', '当前作业', !running, '本体或外挂盒已有未结束的作业')
  const blockers = checks.filter(item => !item.ok)
  return {
    robot, model, skill, params, capabilityAllowed, canFlash: blockers.length === 0,
    checks, blockers, warnings: [], actionImage: skill?.actionImages[model?.id] ?? null, toolLabel: model?.toolLabel ?? ''
  }
}
