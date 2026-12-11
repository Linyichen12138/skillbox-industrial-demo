import { MAP_VERSION } from '../data/factory.js'
import { SKILLS } from '../data/catalog.js'
import { assessDraft, stationFields } from './preflight.js'

export const FLASH_STAGES = ['校验本体与版本', '安全加密写入中', '动作参数复核', '就绪切入监管']

function freezeTree(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeTree)
    Object.freeze(value)
  }
  return value
}

export function makeSnapshot(state, robot, skill, params, createdAt) {
  const stationVersions = Object.fromEntries(stationFields(skill, params).map(({ key }) => {
    const id = params[key]
    return [id, state.stations[id].calibVersion]
  }))
  return freezeTree({
    robotId: robot.id, bodySn: robot.bodySn, hardwareBoxId: robot.hardwareBoxId,
    bindingVersion: robot.bindingVersion, skillId: skill.id, skillVersion: skill.version,
    mapVersion: MAP_VERSION, stationVersions, params: structuredClone(params), createdAt
  })
}

function setJob(state, robotId, job) {
  return { ...state, flashJobs: { ...state.flashJobs, [robotId]: job } }
}

// 领域命令返回下一份 state。重复请求、过期草稿或门控未通过时保留输入引用。
export function createFlashJob(state, robotId, draftRev, now = Date.now()) {
  const draft = state.drafts[robotId]
  if (!draft || (draftRev !== undefined && draftRev !== draft.rev)) return state
  const assessment = assessDraft(state, robotId)
  if (!assessment.canFlash) return state
  const { robot, skill, params } = assessment
  const seq = state.nextFlashSeq
  const job = {
    id: 'flash-' + seq, status: 'flashing', percent: 0, stageIndex: 0, stage: FLASH_STAGES[0], reason: '',
    snapshot: makeSnapshot(state, robot, skill, params, now)
  }
  return { ...setJob(state, robotId, job), nextFlashSeq: seq + 1 }
}

function snapshotProblem(state, robotId, snapshot) {
  const robot = state.robots[robotId]
  if (!robot || robot.bodySn !== snapshot.bodySn || robot.hardwareBoxId !== snapshot.hardwareBoxId ||
      robot.bindingVersion !== snapshot.bindingVersion) return '铭牌、外挂盒或绑定版本已变化'
  if (snapshot.skillVersion !== SKILLS[snapshot.skillId]?.version || snapshot.mapVersion !== MAP_VERSION) {
    return '技能或地图版本已变化'
  }
  // 自己的刷入单不构成冲突，其余门控仍以当前设备及冻结参数复核。
  const checkingState = { ...state, flashJobs: { ...state.flashJobs, [robotId]: null } }
  const assessment = assessDraft(checkingState, robotId, snapshot)
  if (!assessment.canFlash) return assessment.blockers.map(item => item.reason).join('；')
  for (const [id, version] of Object.entries(snapshot.stationVersions)) {
    if (state.stations[id]?.calibVersion !== version) return state.stations[id].name + '标定版本已变化'
  }
  return ''
}

export function recheckFlashJob(state, robotId) {
  const job = state.flashJobs[robotId]
  const reason = snapshotProblem(state, robotId, job.snapshot)
  return reason ? setJob(state, robotId, { ...job, status: 'flash_failed', reason }) : state
}

export function stepFlashJob(state, robotId) {
  const job = state.flashJobs[robotId]
  if (job?.status !== 'flashing') return state
  const checked = recheckFlashJob(state, robotId)
  if (checked !== state) return checked
  const percent = Math.min(100, job.percent + 10)
  const stageIndex = Math.min(3, Math.floor(percent / 25))
  return setJob(state, robotId, {
    ...job, percent, stageIndex, stage: FLASH_STAGES[stageIndex], status: percent === 100 ? 'flash_ready' : 'flashing'
  })
}
