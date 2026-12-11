import test from 'node:test'
import assert from 'node:assert/strict'
import { accessSync } from 'node:fs'
import { BODY_MODELS, SKILLS, CAPABILITY_MATRIX, SKILL_ORDER, QUICK_PRESETS } from '../src/data/catalog.js'
import { MAP_VERSION, MAP_IMAGE, MAP_VIEWBOX, STATIONS, ZONES, ROUTES } from '../src/data/factory.js'
import { VIDEO_MANIFEST } from '../src/data/video-manifest.js'
import { createInitialState } from '../src/data/fixtures.js'
import { validateEntityId, lookupNameplate, validateBindSubmission } from '../src/domain/identity.js'
import { assessDraft, checkBatteryGate, sanitizeParams } from '../src/domain/preflight.js'
import { createFlashJob, stepFlashJob, FLASH_STAGES } from '../src/domain/flash.js'
import { computeMetrics } from '../src/domain/metrics.js'
import { createStore } from '../src/app/store.js'
import { selectMonitorData, selectFloorplanData, selectAllRobots, selectRobotSummary, selectAssessment, selectShiftMetrics } from '../src/app/selectors.js'
import { createSimulator } from '../src/app/simulator.js'

const send = (store, type, fields = {}) => store.dispatch({ type, ...fields })
const dispatchR1 = (store, type, fields = {}) => send(store, type, { robotId: 'r1', ...fields })
const runOf = store => store.getState().runs.r1
const metricsOf = store => selectShiftMetrics(store.getState())

function flashReady(store, robotId = 'r1') {
  const draftRev = store.getState().drafts[robotId].rev
  send(store, 'START_FLASH', { robotId, draftRev, now: 100 })
  for (let i = 0; i < 10; i++) send(store, 'ADVANCE_FLASH', { robotId })
  assert.equal(store.getState().flashJobs[robotId]?.status, 'flash_ready')
}

function startCarrier(params = {}) {
  const store = createStore()
  dispatchR1(store, 'UPDATE_DRAFT', { params })
  flashReady(store)
  dispatchR1(store, 'COMPLETE_FLASH_TO_RUN', { now: 1000 })
  assert.equal(runOf(store).stageId, 'pick')
  return store
}

function reachTable(store) {
  for (const id of ['corridor', 'place_approach', 'place_done']) {
    dispatchR1(store, 'ADVANCE_STAGE')
    assert.equal(runOf(store).stageId, id)
  }
}

test('地图、工位、路线和媒体与本地资产一致', () => {
  assert.equal(MAP_VERSION, 'v2.3.1')
  assert.deepEqual(MAP_VIEWBOX, { width: 1000, height: 750 })
  assert.equal(ZONES.length, 7)
  assert.equal(Object.keys(STATIONS).length, 12)
  const files = new Set([MAP_IMAGE])
  for (const station of Object.values(STATIONS)) {
    assert.equal(station.mapVersion, MAP_VERSION)
    assert.equal(station.calibrated, station.id !== 'buffer_table_2')
    const { box } = ZONES.find(zone => zone.id === station.zoneId)
    assert.ok(station.pos.x >= box.x && station.pos.x <= box.x + box.w)
    assert.ok(station.pos.y >= box.y && station.pos.y <= box.y + box.h)
  }
  assert.deepEqual(ROUTES.r1_pack_to_buffer.waypoints, [STATIONS.pack_out_1.pos, { x: 770, y: 390 }, { x: 497, y: 390 }, STATIONS.buffer_table_1.pos])
  assert.equal(ROUTES.r1_return_empty.waypoints.length, 7)
  assert.deepEqual(ROUTES.r3_prep_to_assembly.waypoints.at(-1), STATIONS.assembly_feed_1.pos)
  for (const model of Object.values(BODY_MODELS)) {
    files.add(model.idleImage).add(model.avatarImage)
    assert.equal(STATIONS[model.defaultStationId].zoneId, model.defaultZoneId)
    for (const skillId of model.allowedSkills) files.add(SKILLS[skillId].actionImages[model.id])
  }
  for (const skill of Object.values(SKILLS)) {
    for (const stage of skill.stages) {
      files.add(stage.povImage).add(stage.endImage)
      if (stage.videoKey) assert.ok(Object.hasOwn(VIDEO_MANIFEST, stage.videoKey))
    }
  }
  for (const path of files) accessSync(new URL('../' + path, import.meta.url))
})

const expected = {
  model_box_handler: ['box_transfer'], model_phone_sorter: ['phone_sort', 'batch_scan'],
  model_line_feeder: ['line_feed'], model_test_loader: ['test_load', 'batch_scan']
}
for (const [modelId, allowed] of Object.entries(expected)) {
  for (const skillId of SKILL_ORDER) {
    test('能力格 ' + modelId + ' × ' + skillId, () => {
      const state = createInitialState()
      const robot = Object.values(state.robots).find(device => device.modelId === modelId)
      delete state.runs[robot.id]
      const draft = { skillId, params: SKILLS[skillId].defaultParams(robot) }
      const cell = CAPABILITY_MATRIX[modelId][skillId]
      const assessment = assessDraft(state, robot.id, draft)
      assert.equal(cell.allowed, allowed.includes(skillId))
      assert.equal(assessment.capabilityAllowed, cell.allowed)
      assert.equal(assessment.canFlash, cell.allowed)
      assert.equal(BODY_MODELS[modelId].allowedSkills.includes(skillId), cell.allowed)
      if (!cell.allowed) assert.match(cell.reason, /[\u4e00-\u9fff]/)
    })
  }
}

test('移动机逐包检查有效读数、充电状态和 20% 边界，固定工位检查市电', () => {
  const state = createInitialState()
  for (const [id, keys] of [['r1', ['main', 'left', 'right']], ['r3', ['main', 'aux']]]) {
    for (const key of keys) {
      const robot = structuredClone(state.robots[id])
      const pack = robot.batteryPacks[key]
      for (const [pct, ok] of [[18, false], [19.9, false], [20, true], [100, true], [101, false], [NaN, false], [null, false], ['20', false]]) {
        pack.pct = pct
        assert.equal(checkBatteryGate(robot).ok, ok)
      }
      pack.pct = 90
      pack.charging = true
      assert.equal(checkBatteryGate(robot).ok, false)
      delete robot.batteryPacks[key]
      assert.equal(checkBatteryGate(robot).ok, false)
    }
  }
  for (const robot of [state.robots.r2, state.robots.r4]) {
    assert.equal(checkBatteryGate(robot).ok, true)
    assert.equal(checkBatteryGate({ ...robot, online: false }).ok, false)
  }
})

test('U03 的两项阻断可按任一顺序修复，单修一项不能刷入', () => {
  for (const order of [['FIX_U03_BATTERY', 'FIX_U03_STATION'], ['FIX_U03_STATION', 'FIX_U03_BATTERY']]) {
    const store = createStore()
    send(store, 'APPLY_U03_BLOCK_DEMO')
    const assessment = () => selectAssessment(store.getState(), 'r1')
    assert.deepEqual(assessment().blockers.map(b => b.id).sort(), ['power', 'targetStationId'])
    assert.match(assessment().blockers[0].reason, /18%/)
    assert.ok(assessment().blockers.some(b => b.reason === STATIONS.buffer_table_2.uncalibratedReason))
    send(store, order[0])
    assert.equal(assessment().canFlash, false)
    assert.equal(assessment().blockers.length, 1)
    send(store, 'START_FLASH')
    assert.equal(store.getState().flashJobs.r1, undefined)
    send(store, order[1])
    assert.equal(assessment().canFlash, true)
    flashReady(store)
  }
})

test('限速、工位标定和地图版本在实际预检生效', () => {
  const state = createInitialState()
  const base = state.drafts.r1
  const assess = patch => assessDraft(state, 'r1', { ...base, params: { ...base.params, ...patch } })
  for (const speed of [0.40001, 0, -1, '', NaN, Infinity]) assert.equal(assess({ carrySpeed: speed }).canFlash, false)
  assert.equal(assess({ carrySpeed: '0.40', emptySpeed: 0.60 }).canFlash, true)
  assert.equal(assess({ emptySpeed: 0.61 }).canFlash, false)
  for (const key of ['sourceStationId', 'targetStationId']) assert.equal(assess({ [key]: 'missing' }).canFlash, false)
  const params = { returnEmptyBox: true, emptyPickupStationId: 'empty_bay_1', emptyDropStationId: 'pack_empty_drop' }
  assert.equal(assess(params).canFlash, true)
  state.stations.pack_empty_drop.mapVersion = 'v2.0.0'
  assert.equal(assess(params).canFlash, false)
  state.stations.empty_bay_1.calibrated = false
  assert.equal(assess(params).blockers.length, 2)
  assert.equal(assess({ ...params, returnEmptyBox: false }).canFlash, true)
  state.stations.pack_out_1.mapVersion = 'v1'
  assert.equal(assess({}).canFlash, false)
})

test('关闭返程带空箱或收空盘会移除关联工位，开启时必须通过标定', () => {
  const store = createStore()
  const params = { returnEmptyBox: false, emptyPickupStationId: 'x', emptyDropStationId: 'y' }
  assert.deepEqual(sanitizeParams('box_transfer', params), { returnEmptyBox: false })
  assert.equal(params.emptyPickupStationId, 'x')
  send(store, 'UPDATE_DRAFT', { params: { returnEmptyBox: true } })
  assert.equal(store.getState().drafts.r1.params.emptyDropStationId, 'pack_empty_drop')
  send(store, 'UPDATE_DRAFT', { params: { returnEmptyBox: false } })
  assert.equal('emptyDropStationId' in store.getState().drafts.r1.params, false)
  send(store, 'ADVANCE_STAGE', { robotId: 'r3' })
  send(store, 'UPDATE_DRAFT', { robotId: 'r3', params: { collectEmptyTray: true } })
  send(store, 'CALIBRATE_STATION', { stationId: 'assembly_empty_1', calibrated: false })
  assert.equal(selectAssessment(store.getState(), 'r3').canFlash, false)
  send(store, 'UPDATE_DRAFT', { robotId: 'r3', params: { collectEmptyTray: false } })
  assert.equal(selectAssessment(store.getState(), 'r3').canFlash, true)
  assert.equal('emptyTrayStationId' in store.getState().drafts.r3.params, false)
})

test('铭牌、外挂盒、周转箱、样机和批次编号相互隔离', () => {
  const ids = { bodySn: 'FMC3-2026-01', hardwareBoxId: 'SB-IND-001', toteId: 'TOTE-001', samplePhoneId: 'PHONE-001', batchId: 'LOT-001' }
  for (const kind of Object.keys(ids)) {
    for (const [actual, value] of Object.entries(ids)) assert.equal(validateEntityId(kind, value).ok, kind === actual)
  }
  assert.match(validateEntityId('hardwareBoxId', 'TOTE-001').reason, /周转箱.*外挂硬件盒/)
  assert.equal(validateEntityId('batchId', 'SO-101').ok, true)
  const state = createInitialState()
  state.robots.r1.hardwareBoxId = 'TOTE-001'
  state.robots.r1.boxOnline = false
  state.drafts.r1.params.toteId = 'PHONE-101'
  state.drafts.r1.params.batchId = 'TOTE-004'
  assert.deepEqual(assessDraft(state, 'r1').blockers.map(b => b.id).sort(), ['batchId', 'hardwareBoxId', 'online', 'toteId'])
})

test('单盒冻结版本和参数，双击幂等，切机和编辑草稿不改变刷入单', () => {
  const store = createStore()
  const original = store.getState()
  const rev = original.drafts.r1.rev
  send(store, 'START_FLASH', { draftRev: rev - 1 })
  assert.equal(store.getState(), original)
  send(store, 'START_FLASH', { draftRev: rev, now: 25 })
  const submitted = store.getState()
  send(store, 'START_FLASH')
  assert.equal(store.getState(), submitted)
  send(store, 'SELECT_ROBOT', { robotId: 'r2' })
  dispatchR1(store, 'UPDATE_DRAFT', { params: { carrySpeed: 0.45, targetStationId: 'buffer_table_2' } })
  const job = store.getState().flashJobs.r1
  assert.deepEqual(job.snapshot, {
    robotId: 'r1', bodySn: 'FMC3-2026-01', hardwareBoxId: 'SB-IND-001', bindingVersion: 1,
    skillId: 'box_transfer', skillVersion: SKILLS.box_transfer.version, mapVersion: MAP_VERSION,
    stationVersions: { pack_out_1: 1, buffer_table_1: 1 }, params: original.drafts.r1.params, createdAt: 25
  })
  assert.throws(() => { job.snapshot.params.carrySpeed = 1 }, TypeError)
  const stages = new Set()
  for (let i = 0; i < 10; i++) {
    dispatchR1(store, 'ADVANCE_FLASH')
    stages.add(store.getState().flashJobs.r1.stage)
  }
  assert.deepEqual([...stages], FLASH_STAGES)
  dispatchR1(store, 'COMPLETE_FLASH_TO_RUN')
  assert.equal(store.getState().monitorRobotId, 'r1')
  assert.equal(runOf(store).snapshot, job.snapshot)
  assert.equal(selectAssessment(store.getState(), 'r1').checks.find(c => c.id === 'runConflict').ok, false)
  const running = store.getState()
  dispatchR1(store, 'COMPLETE_FLASH_TO_RUN')
  assert.equal(store.getState(), running)
})

test('临近写入完成时复核绑定、供电、工位和标定版本；就绪后开工前再次复核', () => {
  for (const [change, expected] of [
    [s => s.robots.r1.bindingVersion++, /绑定版本/],
    [s => { s.robots.r1.hardwareBoxId = 'SB-IND-050' }, /外挂盒/],
    [s => { s.robots.r1.boxOnline = false }, /离线/],
    [s => { s.robots.r1.batteryPacks.right.pct = 19.9 }, /19.9%/],
    [s => { s.stations.buffer_table_1.calibrated = false }, /标定/],
    [s => s.stations.buffer_table_1.calibVersion++, /标定版本/],
    [s => { s.stations.pack_out_1.mapVersion = 'old' }, /地图版本/]
  ]) {
    let state = createFlashJob(createInitialState(), 'r1', 1)
    for (let i = 0; i < 9; i++) state = stepFlashJob(state, 'r1')
    assert.equal(state.flashJobs.r1.percent, 90)
    change(state)
    const job = stepFlashJob(state, 'r1').flashJobs.r1
    assert.equal(job.status, 'flash_failed')
    assert.match(job.reason, expected)
  }
  const store = createStore()
  flashReady(store)
  send(store, 'CALIBRATE_STATION', { stationId: 'pack_out_1' })
  send(store, 'START_RUN')
  assert.equal(store.getState().flashJobs.r1.status, 'flash_failed')
  assert.equal(runOf(store).id, 'initial-r1')
})

test('P04 等待显式确认；旧趟、重复确认、返程失败和重试均不重记交付', () => {
  const store = startCarrier({ tripCount: 2, returnEmptyBox: true })
  const runId = runOf(store).id
  dispatchR1(store, 'CONFIRM_DELIVERY')
  reachTable(store)
  for (let i = 0; i < 3; i++) dispatchR1(store, 'ADVANCE_STAGE')
  assert.equal(metricsOf(store).boxesDelivered, 0)
  dispatchR1(store, 'DELIVERY_CONFIRMED', { now: 4250, runId, tripSeq: 1 })
  assert.equal(runOf(store).status, 'return_running')
  assert.equal(metricsOf(store).boxesDelivered, 1)
  dispatchR1(store, 'CONFIRM_DELIVERY', { runId, tripSeq: 1 })
  dispatchR1(store, 'INJECT_RETURN_FAULT')
  assert.equal(runOf(store).status, 'return_fault')
  assert.equal(metricsOf(store).returnFaults, 1)
  assert.equal(metricsOf(store).boxesDelivered, 1)
  dispatchR1(store, 'ADVANCE_STAGE')
  assert.equal(metricsOf(store).returnSuccess, 0)
  dispatchR1(store, 'RETRY_RETURN')
  dispatchR1(store, 'ADVANCE_STAGE')
  assert.equal(runOf(store).status, 'return_done')
  assert.equal(metricsOf(store).returnSuccess, 1)
  assert.equal(selectAssessment(store.getState(), 'r1').canFlash, false)
  dispatchR1(store, 'ADVANCE_STAGE', { now: 5000 })
  assert.equal(runOf(store).tripSeq, 2)
  reachTable(store)
  dispatchR1(store, 'CONFIRM_DELIVERY', { runId, tripSeq: 1 })
  dispatchR1(store, 'CONFIRM_DELIVERY', { runId: 'old', tripSeq: 2 })
  assert.equal(metricsOf(store).boxesDelivered, 1)
  dispatchR1(store, 'CONFIRM_DELIVERY', { now: 9750, runId, tripSeq: 2 })
  dispatchR1(store, 'ADVANCE_STAGE')
  assert.equal(metricsOf(store).avgCycleSec, 4)
  assert.equal(metricsOf(store).boxesDelivered, 2)
  const events = store.getState().events
  assert.deepEqual(computeMetrics({ events: [...events, ...events] }), metricsOf(store))
  assert.equal(selectAssessment(store.getState(), 'r1').canFlash, true)
})

test('通道礼让原地续跑，放箱桌占满切 E01，解除后落桌定格 P04', () => {
  const store = startCarrier()
  dispatchR1(store, 'ADVANCE_STAGE')
  const monitor = () => selectMonitorData(store.getState())
  const corridorPos = monitor().pos
  dispatchR1(store, 'INJECT_CORRIDOR_HUMAN')
  assert.equal(runOf(store).status, 'wait_human')
  assert.equal(monitor().media.alertCode, '0x8F19')
  assert.equal(monitor().media.alertBanner, '通道检测到人员，已原地礼让，离开后自动继续')
  dispatchR1(store, 'ADVANCE_STAGE')
  dispatchR1(store, 'CLEAR_TABLE_OCCUPIED')
  assert.deepEqual(monitor().pos, corridorPos)
  dispatchR1(store, 'CLEAR_CORRIDOR_HUMAN')
  assert.equal(runOf(store).stageId, 'corridor')
  dispatchR1(store, 'ADVANCE_STAGE')
  dispatchR1(store, 'INJECT_TABLE_OCCUPIED')
  assert.equal(runOf(store).status, 'wait_table')
  assert.equal(monitor().media.alertCode, '0x8F27')
  assert.equal(monitor().media.imageSrc, 'assets/pov/E01.webp')
  assert.equal(monitor().media.alertBanner, '放箱桌上有旧箱子，请拿走后机器人自动继续')
  dispatchR1(store, 'ADVANCE_STAGE')
  dispatchR1(store, 'CONFIRM_DELIVERY')
  assert.equal(runOf(store).status, 'wait_table')
  dispatchR1(store, 'CLEAR_TABLE_OCCUPIED')
  assert.equal(runOf(store).stageId, 'place_approach')
  dispatchR1(store, 'ADVANCE_STAGE')
  assert.equal(monitor().media.imageSrc, 'assets/pov/P04.webp')
  assert.equal(monitor().media.isFinalHold, true)
  assert.equal(metricsOf(store).boxesDelivered, 0)
})

test('持箱跌破 20% 先完成当箱交付，维护同步标红，停靠后禁止新趟', () => {
  for (const action of [
    { type: 'INJECT_MIDTRIP_LOW_BATTERY' },
    { type: 'SET_BATTERY_PACK', pack: 'right', pct: 19.9 }
  ]) {
    const store = startCarrier({ tripCount: 3 })
    dispatchR1(store, 'ADVANCE_STAGE')
    assert.equal(runOf(store).holdingLoad, true)
    store.dispatch({ ...action, robotId: 'r1' })
    send(store, 'SET_ROLE_VIEW', { roleView: 'maint' })
    assert.equal(selectMonitorData(store.getState()).tone, 'danger')
    assert.equal(selectMonitorData(store.getState()).media.alertTone, 'danger')
    assert.equal(runOf(store).lowBatteryFinish, true)
    assert.equal(runOf(store).status, 'running')
    dispatchR1(store, 'ADVANCE_STAGE')
    dispatchR1(store, 'ADVANCE_STAGE')
    assert.equal(runOf(store).stageId, 'place_done')
    assert.equal(metricsOf(store).boxesDelivered, 0)
    dispatchR1(store, 'CONFIRM_DELIVERY')
    assert.equal(runOf(store).status, 'charging')
    assert.equal(metricsOf(store).boxesDelivered, 1)
    assert.deepEqual(selectRobotSummary(store.getState(), 'r1').pos, STATIONS.charge_dock_1.pos)
    dispatchR1(store, 'ADVANCE_STAGE')
    assert.equal(runOf(store).tripSeq, 1)
    assert.equal(metricsOf(store).returnSuccess, 0)
    assert.equal(selectAssessment(store.getState(), 'r1').canFlash, false)
  }
})

test('绑定识别四种新增铭牌，同盒同铭牌幂等，两种冲突和未知铭牌都不能登记', () => {
  const store = createStore()
  const submission = { bodySn: 'IND-SORT-05', hardwareBoxId: 'SB-IND-005', zoneId: 'packing_zone' }
  const validate = patch => validateBindSubmission(store.getState(), { ...submission, ...patch })
  for (const [sn, model] of [['IND-SORT-05', 'model_phone_sorter'], ['IND-CARRY-06', 'model_box_handler'],
    ['IND-FEED-07', 'model_line_feeder'], ['IND-TEST-08', 'model_test_loader']]) assert.equal(lookupNameplate(sn), model)
  assert.equal(validate({}).status, 'ok')
  for (const [patch, status, reason] of [
    [{ bodySn: 'UNKNOWN-999' }, 'unrecognized', /未识别/],
    [{ bodySn: 'IND-SORT-02' }, 'conflict', /铭牌已绑定外挂盒/],
    [{ hardwareBoxId: 'SB-IND-001' }, 'conflict', /外挂盒已绑定本体/],
    [{ hardwareBoxId: 'TOTE-001' }, 'invalid', /周转箱/]
  ]) {
    send(store, 'BIND_NEW_DEVICE', { ...submission, ...patch })
    const result = store.getState().lastBindResult
    assert.equal(result.status, status)
    assert.match(result.reason, reason)
    assert.deepEqual(result.unlockedSkills, [])
    assert.equal(selectAllRobots(store.getState()).length, 4)
  }
  send(store, 'BIND_NEW_DEVICE', submission)
  assert.equal(store.getState().lastBindResult.robotId, 'r5')
  assert.equal(store.getState().robots.r5.modelId, store.getState().robots.r2.modelId)
  assert.equal(selectFloorplanData(store.getState()).pins.length, 5)
  const devices = store.getState().robots
  send(store, 'BIND_NEW_DEVICE', submission)
  assert.equal(store.getState().lastBindResult.status, 'existing')
  assert.equal(store.getState().robots, devices)
  send(store, 'SELECT_SKILL', { robotId: 'r5', skillId: 'batch_scan' })
  flashReady(store, 'r5')
  send(store, 'START_RUN', { robotId: 'r5' })
  send(store, 'ADVANCE_STAGE', { robotId: 'r5' })
  assert.equal(metricsOf(store).scansPassed, 1)
  assert.equal(store.getState().drafts.r2.skillId, 'phone_sort')
})

test('四机初始工段可单独查看，固定工位与供料机分别产生对应的确认事件', () => {
  const store = createStore()
  const first = store.getState()
  assert.deepEqual(selectAllRobots(first).map(r => r.run.stageId), ['place_done', 'sort_pick', 'feed_drop', 'test_load'])
  send(store, 'NAVIGATE', { page: '04' })
  send(store, 'SELECT_MONITOR_ROBOT', { robotId: 'r3' })
  assert.equal(selectFloorplanData(store.getState()).selectedRobotId, 'r3')
  assert.equal(selectMonitorData(store.getState()).skill.id, 'line_feed')
  send(store, 'ADVANCE_STAGE')
  assert.equal(store.getState().runs.r1, first.runs.r1)
  assert.equal(store.getState().runs.r2, first.runs.r2)
  for (const id of ['r2', 'r4']) {
    for (let i = 0; i < 3; i++) send(store, 'ADVANCE_STAGE', { robotId: id })
  }
  assert.deepEqual(metricsOf(store), {
    boxesDelivered: 0, returnSuccess: 0, returnFaults: 0, phonesSorted: 1, traysFed: 1, testsCompleted: 1, scansPassed: 0, avgCycleSec: 0
  })
  send(store, 'UPDATE_DRAFT', { robotId: 'r3', params: { collectEmptyTray: true } })
  flashReady(store, 'r3')
  send(store, 'START_RUN', { robotId: 'r3' })
  for (let i = 0; i < 2; i++) send(store, 'ADVANCE_STAGE', { robotId: 'r3' })
  assert.equal(store.getState().runs.r3.stageId, 'collect_tray')
  assert.deepEqual(selectMonitorData(store.getState()).pos, STATIONS.assembly_empty_1.pos)
  send(store, 'ADVANCE_STAGE', { robotId: 'r3' })
  assert.equal(metricsOf(store).traysFed, 2)
})

test('预设和自然指令只写草稿；订阅可取消；重置恢复独立初始状态', () => {
  const store = createStore()
  let count = 0
  const unsubscribe = store.subscribe(() => count++)
  send(store, 'APPLY_QUICK_PRESET', { robotId: 'r1', presetId: QUICK_PRESETS.r1[1].id })
  assert.equal(store.getState().drafts.r1.params.returnEmptyBox, true)
  send(store, 'APPLY_NATURAL_COMMAND', { text: '把满箱送到 2 号放箱台，搬运 3 趟' })
  assert.equal(store.getState().drafts.r1.params.targetStationId, 'buffer_table_2')
  assert.equal(store.getState().drafts.r1.params.tripCount, 3)
  assert.deepEqual(store.getState().flashJobs, {})
  assert.equal(runOf(store).id, 'initial-r1')
  unsubscribe()
  send(store, 'SET_DEVICES_VIEW', { devicesView: 'map' })
  assert.equal(store.getState().devicesView, 'map')
  assert.equal(count, 2)
  send(store, 'RESET_DEMO', { now: 10 })
  assert.deepEqual(store.getState(), createInitialState(10))
})

test('模拟器可手动推进，等待确认和异常暂停均不受定时推进影响', () => {
  const store = createStore()
  const simulator = createSimulator(store)
  send(store, 'START_FLASH')
  for (let i = 0; i < 10; i++) simulator.tick(100 + i)
  assert.equal(store.getState().flashJobs.r1.status, 'flash_ready')
  send(store, 'START_RUN')
  simulator.tick()
  dispatchR1(store, 'INJECT_CORRIDOR_HUMAN')
  simulator.tick()
  assert.equal(runOf(store).status, 'wait_human')
  dispatchR1(store, 'CLEAR_CORRIDOR_HUMAN')
  for (let i = 0; i < 8; i++) simulator.tick()
  assert.equal(runOf(store).stageId, 'place_done')
  assert.equal(metricsOf(store).boxesDelivered, 0)
  simulator.stop()
})

test('能力矩阵共有 20 格，6 格支持、14 格有拒因', () => {
  assert.deepEqual(SKILL_ORDER, ['box_transfer', 'phone_sort', 'line_feed', 'test_load', 'batch_scan'])
  assert.deepEqual(Object.keys(CAPABILITY_MATRIX), Object.keys(expected))
  const cells = Object.values(CAPABILITY_MATRIX).flatMap(row => Object.values(row))
  assert.equal(cells.length, 20)
  assert.equal(cells.filter(c => c.allowed).length, 6)
  assert.equal(cells.filter(c => !c.allowed && c.reason).length, 14)
})

test('两个独立外挂盒可并行刷入，同一外挂盒的未完成单始终排他', () => {
  const store = createStore()
  send(store, 'BIND_NEW_DEVICE', { bodySn: 'IND-CARRY-06', hardwareBoxId: 'SB-IND-006', zoneId: 'charging_zone' })
  dispatchR1(store, 'START_FLASH')
  send(store, 'START_FLASH', { robotId: 'r5' })
  const state = store.getState()
  assert.notEqual(state.flashJobs.r1.id, state.flashJobs.r5.id)
  send(store, 'ADVANCE_FLASH', { robotId: 'r1', jobId: state.flashJobs.r5.id })
  assert.equal(store.getState(), state)
  const moved = structuredClone(state)
  delete moved.flashJobs.r5
  moved.robots.r5.hardwareBoxId = moved.robots.r1.hardwareBoxId
  assert.equal(assessDraft(moved, 'r5').checks.find(c => c.id === 'flashConflict').ok, false)
  send(store, 'UPDATE_DRAFT', { robotId: 'r5', params: { hardwareBoxId: 'TOTE-001' } })
  assert.match(selectAssessment(store.getState(), 'r5').checks.find(c => c.id === 'draftBox').reason, /周转箱/)
})

test('#3 低电停靠后一次恢复全部电池，保留交付记录并能重新刷入开工', () => {
  const store = startCarrier({ tripCount: 2 })
  dispatchR1(store, 'ADVANCE_STAGE')
  dispatchR1(store, 'INJECT_MIDTRIP_LOW_BATTERY')
  dispatchR1(store, 'ADVANCE_STAGE')
  dispatchR1(store, 'ADVANCE_STAGE')
  dispatchR1(store, 'CONFIRM_DELIVERY')
  const docked = store.getState()
  assert.equal(docked.runs.r1.status, 'charging')
  assert.equal(docked.robots.r1.charging, true)
  assert.equal(selectAssessment(docked, 'r1').canFlash, false)

  send(store, 'SELECT_ROBOT', { robotId: 'r3' })
  const recovered = send(store, 'RECOVER_CHARGING')
  const robot = recovered.robots.r1
  assert.equal(robot.charging, false)
  for (const key of ['main', 'left', 'right']) {
    assert.equal(robot.batteryPacks[key].charging, false)
    assert.ok(robot.batteryPacks[key].pct >= 86)
  }
  assert.equal(checkBatteryGate(robot).ok, true)
  const monitor = selectMonitorData(recovered, 'r1')
  assert.ok(['idle', 'completed'].includes(monitor.status))
  assert.ok(!monitor.run?.lowBatteryFinish)
  assert.equal(monitor.tone, 'ok')
  assert.equal(selectAssessment(recovered, 'r1').canFlash, true)
  assert.equal(recovered.robots.r3, docked.robots.r3)
  assert.equal(recovered.events, docked.events)
  assert.equal(metricsOf(store).boxesDelivered, 1)
  flashReady(store)
  dispatchR1(store, 'START_RUN')
  assert.equal(runOf(store).status, 'running')
  assert.notEqual(runOf(store).id, docked.runs.r1.id)
})

test('#3 恢复顺序为显式设备、监管设备、1 号机，普通作业保持当前工段', () => {
  const initial = createInitialState()
  const store = createStore(initial)
  send(store, 'SELECT_MONITOR_ROBOT', { robotId: 'r3' })
  send(store, 'SET_BATTERY_PACK', { robotId: 'r3', pack: 'aux', pct: 12, charging: true })
  const before = store.getState()
  const explicit = dispatchR1(store, 'RECOVER_CHARGING')
  assert.equal(explicit.robots.r3, before.robots.r3)
  assert.ok(checkBatteryGate(explicit.robots.r1).minPct >= 86)
  const monitored = send(store, 'RECOVER_CHARGING')
  assert.equal(monitored.robots.r1, explicit.robots.r1)
  assert.equal(checkBatteryGate(monitored.robots.r3).ok, true)
  assert.ok(checkBatteryGate(monitored.robots.r3).minPct >= 86)
  assert.equal(monitored.runs.r3, initial.runs.r3)

  const noMonitor = createStore({ ...initial, monitorRobotId: null, selectedRobotId: 'r2' })
  assert.ok(checkBatteryGate(send(noMonitor, 'RECOVER_CHARGING').robots.r1).minPct >= 86)
})

test('#8 绑定按机型覆盖区域校验，固定机型的对应工位必须存在于所选车间', () => {
  for (const [bodySn, zoneId, otherZone, expectedZoneName, stationId] of [
    ['IND-SORT-05', 'packing_zone', 'aging_zone', '分拣包装车间', 'sort_bench_1'],
    ['IND-TEST-08', 'aging_zone', 'packing_zone', '检测老化车间', 'aging_rack_1'],
    ['IND-FEED-07', 'assembly_zone', 'packing_zone', '整机组装车间'],
    ['IND-CARRY-06', 'finished_buffer', 'prep_zone', '成品暂存库']
  ]) {
    const store = createStore()
    const binding = { bodySn, hardwareBoxId: 'SB-IND-005', zoneId }
    const rejected = send(store, 'BIND_NEW_DEVICE', { ...binding, zoneId: otherZone })
    assert.equal(rejected.lastBindResult.status, 'invalid', bodySn)
    assert.ok(rejected.lastBindResult.reason.includes(expectedZoneName))
    assert.deepEqual(rejected.lastBindResult.unlockedSkills, [])
    assert.equal(Object.keys(rejected.robots).length, 4)
    if (stationId) {
      for (const missing of [true, false]) {
        const state = createInitialState()
        if (missing) delete state.stations[stationId]
        else state.stations[stationId].zoneId = otherZone
        const result = validateBindSubmission(state, binding)
        assert.equal(result.status, 'invalid')
        assert.match(result.reason, /工位/)
      }
    }
    const accepted = send(store, 'BIND_NEW_DEVICE', binding)
    assert.equal(accepted.lastBindResult.status, 'ok')
    assert.equal(accepted.robots.r5.zoneId, zoneId)
    assert.equal(validateBindSubmission(accepted, binding).status, 'existing')
    assert.equal(validateBindSubmission(accepted, { ...binding, zoneId: otherZone }).status, 'invalid')
  }
})

test('#9 返程带空箱与收空盘指令优先识别否定，只清理各自关联工位', () => {
  for (const [robotId, command, option, flag, stations] of [
    ['r1', '搬运满箱', '带空箱', 'returnEmptyBox', ['emptyPickupStationId', 'emptyDropStationId']],
    ['r3', '给组装线补料', '收空盘', 'collectEmptyTray', ['emptyTrayStationId']]
  ]) {
    const store = createStore()
    const apply = suffix => send(store, 'APPLY_NATURAL_COMMAND', { robotId, text: command + '，' + suffix }).drafts[robotId].params
    for (const prefix of ['不', '不要', '不用', '无需', '不需要', '别', '不必', '请勿', '不用再', '不要顺便']) {
      const positive = apply('返程' + option)
      assert.equal(positive[flag], true)
      assert.ok(stations.every(key => positive[key]))
      const phrase = '原计划' + option + '，本趟' + prefix + option
      const negative = apply(phrase)
      assert.equal(negative[flag], false, phrase)
      assert.ok(stations.every(key => !Object.hasOwn(negative, key)))
    }
    assert.equal(apply('不要加速，返程' + option)[flag], true)
    const last = send(store, 'APPLY_NATURAL_COMMAND', { robotId, text: '无需' + option }).drafts[robotId]
    assert.equal(last.params[flag], false)
    assert.ok(stations.every(key => !Object.hasOwn(last.params, key)))
  }
})
