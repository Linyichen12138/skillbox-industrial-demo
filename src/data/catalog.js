import { STATIONS } from './factory.js'

const CARRY = 'model_box_handler'
const SORT = 'model_phone_sorter'
const FEED = 'model_line_feeder'
const TEST = 'model_test_loader'

export const SKILL_ORDER = ['box_transfer', 'phone_sort', 'line_feed', 'test_load', 'batch_scan']

// 列顺序由 SKILL_ORDER 定义。空拒因表示该硬件已支持这个技能。
const capabilityReasons = {
  [CARRY]: ['', '搬箱夹臂无法逐台夹取手机', '搬箱夹臂没有料盘托架', '搬箱夹臂无法伸入测试柜', '机身没有批次扫码头'],
  [SORT]: ['固定工作台不能跨车间搬箱', '', '固定工作台不能向产线送料', '分拣夹具无法对接测试柜', ''],
  [FEED]: ['料盘托架无法夹住成品箱', '供料机没有手机分拣夹具', '', '料盘托架无法对接测试柜', '供料机没有批次扫码头'],
  [TEST]: ['检测工位不能跨车间搬箱', '检测夹具没有装箱机构', '检测工位不能向产线送料', '', '']
}

export const CAPABILITY_MATRIX = Object.fromEntries(Object.entries(capabilityReasons).map(([modelId, reasons]) =>
  [modelId, Object.fromEntries(SKILL_ORDER.map((skillId, i) => [skillId, { allowed: !reasons[i], reason: reasons[i] }]))]
))

function body(id, name, shortName, n, mobility, toolLabel, capabilities, defaultStationId, coveredZoneIds) {
  return [id, {
    id, name, shortName, mobility, mobilityLabel: mobility === 'mobile' ? '移动机' : '固定工位',
    toolLabel, capabilities, idleImage: 'assets/robots/R0' + n + '.webp',
    avatarImage: 'assets/avatars/R0' + n + '.webp', defaultZoneId: STATIONS[defaultStationId].zoneId,
    defaultStationId, coveredZoneIds, allowedSkills: SKILL_ORDER.filter(skill => CAPABILITY_MATRIX[id][skill].allowed)
  }]
}

export const BODY_MODELS = Object.fromEntries([
  body(CARRY, '1号双臂轮式搬箱机', '双臂搬箱机', 1, 'mobile', '双臂抱箱夹具', ['抱箱', '轮式导航'], 'charge_dock_1', ['packing_zone', 'corridor', 'finished_buffer', 'charging_zone']),
  body(SORT, '2号手机分拣装箱机', '手机分拣机', 2, 'fixed', '手机分拣夹具与扫码头', ['分拣', '装箱', '扫码'], 'sort_bench_1', ['packing_zone']),
  body(FEED, '3号产线供料机', '产线供料机', 3, 'mobile', '料盘托架', ['托盘搬运', '线边对接'], 'charge_dock_3', ['prep_zone', 'corridor', 'assembly_zone', 'charging_zone']),
  body(TEST, '4号检测上下料机', '检测上下料机', 4, 'fixed', '测试柜夹具与扫码头', ['上下料', '扫码'], 'aging_rack_1', ['aging_zone'])
])

const textField = (key, label) => ({ key, label, type: 'text' })
const numberField = (key, label, step, min) => ({ key, label, type: 'number', step, min })
const toggle = (key, label) => ({ key, label, type: 'checkbox' })
function stationField(key, label, ids, visibleWhen) {
  return {
    key, label, type: 'select', options: ids.map(value => ({ value, label: STATIONS[value].name })),
    ...(visibleWhen && { visibleWhen })
  }
}

const batch = textField('batchId', '生产批次号')
const tote = textField('toteId', '周转箱编号')
const phone = textField('samplePhoneId', '样机编号')
const batchId = 'SO-001'
const toteId = 'TOTE-001'
const samplePhoneId = 'PHONE-001'
const source = (ids) => stationField('sourceStationId', '起点工位', ids)
const target = (ids) => stationField('targetStationId', '终点工位', ids)
const image = n => 'assets/pov/P' + n + '.webp'
const action = n => 'assets/actions/S0' + n + '.webp'

function stage(id, label, pov, end, pos, videoKey = null) {
  return {
    id, label, povImage: image(pov), endImage: image(end), videoKey,
    mapPos: typeof pos === 'string' ? { ...STATIONS[pos].pos } : pos
  }
}

export const SKILLS = {
  box_transfer: {
    id: 'box_transfer', indexLabel: '①', name: '整箱搬运入库', version: '1.0.0',
    shortDesc: '从包装区抱取满箱，沿主通道送到暂存库。', actionImages: { [CARRY]: action(1) },
    fields: [
      source(['pack_out_1']), target(['buffer_table_1', 'buffer_table_2']), batch, tote,
      numberField('carrySpeed', '抱箱速度（m/s）', 0.01, 0.01),
      numberField('emptySpeed', '空载速度（m/s）', 0.01, 0.01),
      numberField('tripCount', '搬运趟数', 1, 1), toggle('returnEmptyBox', '返程带空箱'),
      stationField('emptyPickupStationId', '取空箱位', ['empty_bay_1'], 'returnEmptyBox'),
      stationField('emptyDropStationId', '空箱补给位', ['pack_empty_drop'], 'returnEmptyBox')
    ],
    defaultParams: () => ({
      sourceStationId: 'pack_out_1', targetStationId: 'buffer_table_1', batchId, toteId,
      carrySpeed: 0.35, emptySpeed: 0.50, tripCount: 1, returnEmptyBox: false
    }),
    stages: [
      stage('pick', '抱取成品箱', '01', '01', 'pack_out_1', 'r1-pick'),
      stage('corridor', '通过中央物流主通道', '02', '02', { x: 635, y: 390 }, 'r1-corridor'),
      stage('place_approach', '对准放箱台', '03', '04', 'buffer_table_1', 'r1-place'),
      stage('place_done', '满箱落桌，等待交付确认', '04', '04', 'buffer_table_1')
    ]
  },
  phone_sort: {
    id: 'phone_sort', indexLabel: '②', name: '手机分拣装箱', version: '1.0.0',
    shortDesc: '识别手机并逐台分拣入箱。', actionImages: { [SORT]: action(2) },
    fields: [source(['sort_bench_1']), target(['sort_bench_1']), batch, tote, phone],
    defaultParams: () => ({ sourceStationId: 'sort_bench_1', targetStationId: 'sort_bench_1', batchId, toteId, samplePhoneId }),
    stages: [
      stage('sort_pick', '识别并夹取手机', '05', '05', 'sort_bench_1', 'r2-sort'),
      stage('sort_place', '手机分拣入箱', '05', '05', 'sort_bench_1')
    ]
  },
  line_feed: {
    id: 'line_feed', indexLabel: '③', name: '产线物料补给', version: '1.0.0',
    shortDesc: '从备料区取盘，向组装线边料口补料。', actionImages: { [FEED]: action(4) },
    fields: [source(['prep_rack_1']), target(['assembly_feed_1']), batch, toggle('collectEmptyTray', '收空盘'),
      stationField('emptyTrayStationId', '空盘回收口', ['assembly_empty_1'], 'collectEmptyTray')],
    defaultParams: () => ({ sourceStationId: 'prep_rack_1', targetStationId: 'assembly_feed_1', batchId, collectEmptyTray: false }),
    stages: [stage('feed_pick', '备料区取盘', '07', '07', 'prep_rack_1'), stage('feed_drop', '线边料口供料', '08', '08', 'assembly_feed_1')]
  },
  test_load: {
    id: 'test_load', indexLabel: '④', name: '检测架上下料', version: '1.0.0',
    shortDesc: '对接测试柜，完成样机上下料。', actionImages: { [TEST]: action(5) },
    fields: [source(['aging_rack_1']), target(['aging_rack_1']), batch, phone],
    defaultParams: () => ({ sourceStationId: 'aging_rack_1', targetStationId: 'aging_rack_1', batchId, samplePhoneId }),
    stages: [stage('test_load', '样机上架检测', '09', '09', 'aging_rack_1'), stage('test_unload', '检测完成下架', '09', '09', 'aging_rack_1')]
  },
  batch_scan: {
    id: 'batch_scan', indexLabel: '⑤', name: '批次扫码核对', version: '1.0.0',
    shortDesc: '在本机工位扫码核对生产批次。', actionImages: { [SORT]: action(3), [TEST]: action(6) },
    fields: [source(['sort_bench_1', 'aging_rack_1']), target(['sort_bench_1', 'aging_rack_1']), batch, phone],
    defaultParams: robot => {
      const stationId = BODY_MODELS[robot.modelId].defaultStationId
      return { sourceStationId: stationId, targetStationId: stationId, batchId, samplePhoneId }
    },
    stages: [stage('scan', '读取并核对批次码', '06', '06', 'sort_bench_1')]
  }
}

export const NAMEPLATE_REGISTRY = {
  'FMC3-2026-01': CARRY, 'IND-SORT-02': SORT, 'IND-FEED-03': FEED, 'IND-TEST-04': TEST,
  'IND-SORT-05': SORT, 'IND-CARRY-06': CARRY, 'IND-FEED-07': FEED, 'IND-TEST-08': TEST
}

function preset(skillId, label, params = {}) {
  return { id: skillId, skillId, label, params }
}
const carryPresets = [
  preset('box_transfer', '把成品箱送到 1 号放箱台'),
  { id: 'carry-return-empty', skillId: 'box_transfer', label: '满箱入库，返程带空箱', params: {
    returnEmptyBox: true, emptyPickupStationId: 'empty_bay_1', emptyDropStationId: 'pack_empty_drop'
  } }
]
const sortPresets = [preset('phone_sort', '把手机分拣装箱'), preset('batch_scan', '核对手机批次')]
const feedPresets = [preset('line_feed', '给组装线补料')]
const testPresets = [preset('test_load', '给检测架上下料'), preset('batch_scan', '核对检测批次')]

export const QUICK_PRESETS = {
  r1: carryPresets, r2: sortPresets, r3: feedPresets, r4: testPresets,
  [CARRY]: carryPresets, [SORT]: sortPresets, [FEED]: feedPresets, [TEST]: testPresets
}
