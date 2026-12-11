import { BODY_MODELS, NAMEPLATE_REGISTRY, SKILLS } from '../data/catalog.js'
import { ZONES } from '../data/factory.js'

const entityTypes = {
  bodySn: { label: '本体铭牌', pattern: /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/ },
  hardwareBoxId: { label: '外挂硬件盒', pattern: /^SB-IND-[A-Z0-9]+(?:-[A-Z0-9]+)*$/, format: 'SB-IND-xxx' },
  toteId: { label: '周转箱', pattern: /^TOTE-[A-Z0-9]+(?:-[A-Z0-9]+)*$/, format: 'TOTE-xxx' },
  samplePhoneId: { label: '样机', pattern: /^PHONE-[A-Z0-9]+(?:-[A-Z0-9]+)*$/, format: 'PHONE-xxx' },
  batchId: { label: '生产批次', pattern: /^(?:SO|LOT)-[A-Z0-9]+(?:-[A-Z0-9]+)*$/, format: 'SO-xxx 或 LOT-xxx' }
}

export function validateEntityId(kind, rawValue) {
  const value = typeof rawValue === 'string' ? rawValue.trim() : ''
  const type = Object.hasOwn(entityTypes, kind) && entityTypes[kind]
  if (!type) return { ok: false, value, reason: '未知的编号类型' }

  const actualKind = Object.keys(entityTypes).find(key => key !== 'bodySn' && entityTypes[key].pattern.test(value))
  if (actualKind && actualKind !== kind) {
    return { ok: false, value, reason: value + ' 是' + entityTypes[actualKind].label + '编号，请填写' + type.label + '编号' }
  }
  const ok = type.pattern.test(value) && (kind !== 'bodySn' || !/^(?:SB|TOTE|PHONE|SO|LOT)-/.test(value))
  return { ok, value, reason: ok ? '' : type.label + '编号格式错误，请填写' + (type.format || '机身铭牌序列号') }
}

export function lookupNameplate(bodySn) {
  const { value, ok } = validateEntityId('bodySn', bodySn)
  return ok && Object.hasOwn(NAMEPLATE_REGISTRY, value) ? NAMEPLATE_REGISTRY[value] : null
}

export function validateBindSubmission(state, { bodySn, hardwareBoxId, zoneId }) {
  const body = validateEntityId('bodySn', bodySn)
  const box = validateEntityId('hardwareBoxId', hardwareBoxId)
  const reject = (status, reason) => ({ ok: false, status, reason, message: reason, unlockedSkills: [] })
  const accept = (status, modelId, fields) => {
    const model = BODY_MODELS[modelId]
    return {
      ok: true, status, modelId, model, message: status === 'existing' ? '该铭牌与外挂盒已绑定' : '已识别机型，可绑定上线',
      unlockedSkills: model.allowedSkills.map(id => SKILLS[id].name), ...fields
    }
  }
  if (!body.ok || !box.ok) return reject('invalid', body.reason || box.reason)
  const devices = Object.values(state.robots)
  const byBody = devices.find(robot => robot.bodySn === body.value)
  const byBox = devices.find(robot => robot.hardwareBoxId === box.value)
  if (byBody && byBody !== byBox) return reject('conflict', '该铭牌已绑定外挂盒 ' + byBody.hardwareBoxId)
  if (byBox && byBox !== byBody) return reject('conflict', '该外挂盒已绑定本体 ' + byBox.bodySn)
  const modelId = lookupNameplate(body.value)
  if (!modelId) return reject('unrecognized', '未识别本体铭牌，无法开放技能')
  const model = BODY_MODELS[modelId]
  const selectedZoneId = zoneId ?? byBody?.zoneId
  const zone = ZONES.find(item => item.id === selectedZoneId)
  if (!zone) return reject('invalid', '请选择有效的绑定区域')
  if (!model.coveredZoneIds.includes(zone.id)) {
    const names = ZONES.filter(item => model.coveredZoneIds.includes(item.id)).map(item => item.name)
    return reject('invalid', model.shortName + '仅支持部署在「' + names.join('、') + '」')
  }
  if (model.mobility === 'fixed' && state.stations[model.defaultStationId]?.zoneId !== zone.id) {
    return reject('invalid', '「' + zone.name + '」内缺少' + model.shortName + '可用的固定工位')
  }
  if (byBody) return accept('existing', modelId, { robotId: byBody.id })
  return accept('ok', modelId, { bodySn: body.value, hardwareBoxId: box.value, zoneId })
}
