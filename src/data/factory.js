export const MAP_IMAGE = 'assets/map/M01.webp'
export const MAP_VIEWBOX = { width: 1000, height: 750 }
export const MAP_VERSION = 'v2.3.1'

function zone(id, name, shortName, row, x, y, w, h, role) {
  const centerX = x + w / 2
  const doorY = row === 'top' ? y + h : row === 'bottom' ? y : y + h / 2
  return {
    id, name, shortName, row, box: { x, y, w, h },
    labelPos: { x: centerX, y: y + 27 }, doorPos: { x: centerX, y: doorY }, role
  }
}

export const ZONES = [
  zone('prep_zone', '来料备料区', '备料', 'top', 24, 24, 290, 285, '接收来料与备齐料盘'),
  zone('assembly_zone', '整机组装车间', '组装', 'top', 324, 24, 346, 285, '整机组装与线边供料'),
  zone('aging_zone', '检测老化车间', '检测', 'top', 684, 24, 292, 285, '整机测试与老化'),
  zone('corridor', '中央物流主通道', '主通道', 'middle', 14, 328, 972, 124, '跨车间物流通行'),
  zone('charging_zone', '空箱与充电区', '空箱与充电', 'bottom', 24, 468, 290, 264, '空箱领取与车辆充电'),
  zone('finished_buffer', '成品暂存库', '成品暂存', 'bottom', 324, 468, 346, 264, '接收成品满箱'),
  zone('packing_zone', '分拣包装车间', '分拣包装', 'bottom', 684, 468, 292, 264, '手机分拣、装箱与出箱')
]

function station(id, name, zoneId, kind, x, y, tagCode, uncalibratedReason) {
  return {
    id, name, zoneId, kind, pos: { x, y }, mapVersion: MAP_VERSION,
    calibVersion: 1, calibrated: !uncalibratedReason, tagCode,
    ...(uncalibratedReason && { uncalibratedReason })
  }
}

export const STATIONS = Object.fromEntries([
  station('pack_out_1', '分拣包装出箱口', 'packing_zone', 'outfeed', 770, 505, 'PACK-OUT-01'),
  station('buffer_table_1', '成品暂存 1 号放箱台', 'finished_buffer', 'table', 497, 585, 'BUF-01'),
  station('buffer_table_2', '成品暂存 2 号放箱台', 'finished_buffer', 'table', 572, 585, 'BUF-02', '目标 2 号放箱台未检测到桌沿定位码'),
  station('empty_bay_1', '空箱库取空箱位', 'charging_zone', 'pickup', 170, 555, 'EMPTY-01'),
  station('pack_empty_drop', '包装区空箱补给位', 'packing_zone', 'drop', 865, 545, 'PACK-EMPTY'),
  station('charge_dock_1', '1 号机充电待命位', 'charging_zone', 'charger', 118, 625, 'DOCK-01'),
  station('charge_dock_3', '3 号机充电待命位', 'charging_zone', 'charger', 220, 625, 'DOCK-03'),
  station('sort_bench_1', '分拣包装 1 号工作台', 'packing_zone', 'bench', 830, 575, 'SORT-01'),
  station('prep_rack_1', '来料备料 1 号料架', 'prep_zone', 'rack', 169, 195, 'PREP-01'),
  station('assembly_feed_1', '整机组装 1 号线边料口', 'assembly_zone', 'feed', 497, 205, 'ASSY-01'),
  station('assembly_empty_1', '组装线空料盘回收口', 'assembly_zone', 'pickup', 585, 205, 'ASSY-EMPTY'),
  station('aging_rack_1', '检测老化 1 号测试柜', 'aging_zone', 'rack', 830, 190, 'TEST-01')
].map(item => [item.id, item]))

function route(id, name, points) {
  return [id, { id, name, waypoints: points.map(point =>
    typeof point === 'string' ? { ...STATIONS[point].pos } : { x: point, y: 390 }
  ) }]
}

export const ROUTES = Object.fromEntries([
  route('r1_pack_to_buffer', '满箱搬运入库', ['pack_out_1', 770, 497, 'buffer_table_1']),
  route('r1_return_empty', '返程空箱补给', ['buffer_table_1', 497, 170, 'empty_bay_1', 170, 865, 'pack_empty_drop']),
  route('r3_prep_to_assembly', '产线供料', ['prep_rack_1', 169, 497, 'assembly_feed_1'])
])
