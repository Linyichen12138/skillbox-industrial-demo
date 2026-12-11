import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BODY_MODELS, SKILLS } from '../src/data/catalog.js';
import { createStore } from '../src/app/store.js';
import { selectMonitorData } from '../src/app/selectors.js';
import { renderSelectPage } from '../src/pages/select.js';
import { renderConfigurePage } from '../src/pages/configure.js';
import { renderFlashPage } from '../src/pages/flash.js';
import { renderMonitorPage } from '../src/pages/monitor.js';
import { renderDevicesPage } from '../src/pages/devices.js';
import { renderBindDialogHtml } from '../src/ui/bind-dialog.js';
import { ZONES } from '../src/data/factory.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('6 组技能动作图 S01–S06 与第一视角 P01–P10 严格一一对应无串图', () => {
  assert.equal(SKILLS.box_transfer.actionImages.model_box_handler, 'assets/actions/S01.webp');
  assert.equal(SKILLS.phone_sort.actionImages.model_phone_sorter, 'assets/actions/S02.webp');
  assert.equal(SKILLS.batch_scan.actionImages.model_phone_sorter, 'assets/actions/S03.webp');
  assert.equal(SKILLS.line_feed.actionImages.model_line_feeder, 'assets/actions/S04.webp');
  assert.equal(SKILLS.test_load.actionImages.model_test_loader, 'assets/actions/S05.webp');
  assert.equal(SKILLS.batch_scan.actionImages.model_test_loader, 'assets/actions/S06.webp');

  assert.equal(SKILLS.phone_sort.stages[0].povImage, 'assets/pov/P05.webp');
  assert.equal(SKILLS.batch_scan.stages[0].povImage, 'assets/pov/P06.webp');
  assert.equal(SKILLS.line_feed.stages[0].povImage, 'assets/pov/P07.webp');
  assert.equal(SKILLS.line_feed.stages[1].povImage, 'assets/pov/P08.webp');
  assert.equal(SKILLS.test_load.stages[0].povImage, 'assets/pov/P09.webp');

  // 4 号检测机切到批次扫码时必须显示 P10.webp 而非 P09.webp
  const store = createStore();
  store.dispatch({ type: 'SELECT_ROBOT', robotId: 'r4' });
  store.dispatch({ type: 'SELECT_SKILL', robotId: 'r4', skillId: 'batch_scan' });
  // 结束初始 r4 运行以允许刷入扫码技能
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r4' });
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r4' });
  store.dispatch({ type: 'START_FLASH', robotId: 'r4' });
  for (let i = 0; i < 12; i++) {
    const j = store.getState().flashJobs.r4;
    if (!j || j.status !== 'flashing') break;
    store.dispatch({ type: 'ADVANCE_FLASH', robotId: 'r4', jobId: j.id });
  }
  store.dispatch({ type: 'COMPLETE_FLASH_TO_RUN', robotId: 'r4' });
  const m4 = selectMonitorData(store.getState(), 'r4');
  assert.equal(m4.media.imageSrc, 'assets/pov/P10.webp');
});

test('28 张 WebP 静态素材全部存在且总包体控制在 3MB 内', () => {
  const expected = [
    'assets/map/M01.webp',
    'assets/box/H01.webp',
    'assets/box/H02.webp',
    ...['R01', 'R02', 'R03', 'R04'].map((n) => `assets/robots/${n}.webp`),
    ...['R01', 'R02', 'R03', 'R04'].map((n) => `assets/avatars/${n}.webp`),
    ...['S01', 'S02', 'S03', 'S04', 'S05', 'S06'].map((n) => `assets/actions/${n}.webp`),
    ...['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08', 'P09', 'P10', 'E01'].map((n) => `assets/pov/${n}.webp`)
  ];
  let totalBytes = 0;
  for (const rel of expected) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `缺少素材文件: ${rel}`);
    totalBytes += fs.statSync(full).size;
  }
  assert.ok(totalBytes < 3 * 1024 * 1024, `素材总大小超标: ${totalBytes} bytes`);
});

test('源码零办公版残留且零第三方手机厂牌字样', () => {
  const forbidden = ['拿铁', '茶水间', '咖啡', '小米', 'Xiaomi', 'coffee_serve', 'venue_floorplan'];
  const files = [
    path.join(ROOT, 'index.html'),
    ...fs.readdirSync(path.join(ROOT, 'src'), { recursive: true })
      .filter((f) => f.endsWith('.js') || f.endsWith('.css'))
      .map((f) => path.join(ROOT, 'src', f))
  ];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const word of forbidden) {
      assert.ok(!text.includes(word), `${path.relative(ROOT, file)} 包含禁止残留词: ${word}`);
    }
  }
});

test('01–05 五页及异常态、双视角、新盒弹窗均可正常渲染且安全转义', () => {
  const store = createStore();
  const ui = { commandText: '', showAllSkills: false };

  const p1 = renderSelectPage(store.getState(), ui);
  assert.ok(p1.includes('1号双臂搬箱机'));
  assert.ok(p1.includes('assets/robots/R01.webp'));

  // U03 双阻断渲染
  store.dispatch({ type: 'APPLY_U03_BLOCK_DEMO' });
  const p2Block = renderConfigurePage(store.getState(), ui);
  assert.ok(p2Block.includes('预检未通过'));
  assert.ok(p2Block.includes('18%'));
  assert.ok(p2Block.includes('未检测到桌沿定位码'));

  // 修复两项 -> 通过 -> 刷入 03 -> 进入 04
  store.dispatch({ type: 'FIX_U03_BATTERY' });
  store.dispatch({ type: 'FIX_U03_STATION' });
  const p2Pass = renderConfigurePage(store.getState(), ui);
  assert.ok(p2Pass.includes('预检通过'));

  store.dispatch({ type: 'START_FLASH', robotId: 'r1' });
  const p3 = renderFlashPage(store.getState());
  assert.ok(p3.includes('assets/box/H01.webp'));
  assert.ok(p3.includes('SB-IND-001'));

  for (let i = 0; i < 12; i++) {
    const j = store.getState().flashJobs.r1;
    if (!j || j.status !== 'flashing') break;
    store.dispatch({ type: 'ADVANCE_FLASH', robotId: 'r1', jobId: j.id });
  }
  store.dispatch({ type: 'COMPLETE_FLASH_TO_RUN', robotId: 'r1' });
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
  store.dispatch({ type: 'INJECT_TABLE_OCCUPIED', robotId: 'r1' });

  const p4Worker = renderMonitorPage(store.getState());
  assert.ok(p4Worker.includes('assets/pov/E01.webp'));
  assert.ok(p4Worker.includes('0x8F27'));

  store.dispatch({ type: 'SET_ROLE_VIEW', roleView: 'maint' });
  const p4Maint = renderMonitorPage(store.getState());
  assert.ok(p4Maint.includes('维护工程师技术详情'));

  const p5Map = renderDevicesPage(store.getState());
  assert.ok(p5Map.includes('assets/map/M01.webp'));
  store.dispatch({ type: 'SET_DEVICES_VIEW', devicesView: 'cards' });
  const p5Cards = renderDevicesPage(store.getState());
  assert.ok(p5Cards.includes('4号检测上下料机'));

  // 弹窗 XSS 转义守卫
  const modalHtml = renderBindDialogHtml({
    open: true,
    form: { bodySn: '<img src=x onerror=alert(1)>', hardwareBoxId: 'SB-IND-005', zoneId: 'packing_zone' },
    preview: { status: 'invalid', message: '<script>bad()</script>' },
    zones: ZONES
  });
  assert.ok(!modalHtml.includes('<script>bad()</script>'));
  assert.ok(modalHtml.includes('&lt;script&gt;'));
});

test('同坐标绑定新机后地图点位自动错开，且多趟搬运提供开始下一趟按钮', async () => {
  const { renderFloorplanHtml } = await import('../src/ui/floorplan.js');
  const { selectFloorplanData } = await import('../src/app/selectors.js');
  const store = createStore();
  store.dispatch({ type: 'BIND_NEW_DEVICE', bodySn: 'IND-SORT-05', hardwareBoxId: 'SB-IND-005', zoneId: 'packing_zone' });
  const svg = renderFloorplanHtml(selectFloorplanData(store.getState()));
  const r2Match = svg.match(/data-robot-id="r2"[\s\S]*?<circle cx="([^"]+)"/);
  const r5Match = svg.match(/data-robot-id="r5"[\s\S]*?<circle cx="([^"]+)"/);
  assert.ok(r2Match && r5Match, '地图应同时渲染 r2 与 r5');
  assert.notEqual(r2Match[1], r5Match[1], '同工位 r2 与 r5 圆点横坐标必须错开');

  // 2 趟搬箱首趟返程完成后应出现「开始下一趟」按钮
  store.dispatch({ type: 'UPDATE_DRAFT', robotId: 'r1', params: { tripCount: 2 } });
  store.dispatch({ type: 'START_FLASH', robotId: 'r1' });
  for (let i = 0; i < 12; i++) {
    const j = store.getState().flashJobs.r1;
    if (!j || j.status !== 'flashing') break;
    store.dispatch({ type: 'ADVANCE_FLASH', robotId: 'r1', jobId: j.id });
  }
  store.dispatch({ type: 'COMPLETE_FLASH_TO_RUN', robotId: 'r1' });
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
  store.dispatch({ type: 'CONFIRM_DELIVERY', robotId: 'r1' });
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
  const monitorHtml = renderMonitorPage(store.getState());
  assert.ok(monitorHtml.includes('开始下一趟（第 2/2 趟）'), '多趟首趟返程后必须显示开始下一趟入口');
});

test('第 2 轮边缘问题回归守卫：重选技能不丢草稿、小数/负数趟数拦截、03 新草稿显示、3号收空盘步骤条与 1号待命图 H02', () => {
  const store = createStore();

  // 1) 重选当前技能不清空已改参数
  store.dispatch({ type: 'UPDATE_DRAFT', robotId: 'r1', params: { batchId: 'LOT-002' } });
  store.dispatch({ type: 'SELECT_SKILL', robotId: 'r1', skillId: 'box_transfer' });
  assert.equal(store.getState().drafts.r1.params.batchId, 'LOT-002');

  // 2) 自然指令小数/负数趟数不误解析为正整数
  const beforeInvalid = store.getState();
  store.dispatch({ type: 'APPLY_NATURAL_COMMAND', robotId: 'r1', text: '把成品箱送到 1 号放箱台，搬运 1.5 趟' });
  assert.equal(store.getState(), beforeInvalid);
  store.dispatch({ type: 'APPLY_NATURAL_COMMAND', robotId: 'r1', text: '把成品箱送到 1 号放箱台，搬运 -2 趟' });
  assert.equal(store.getState(), beforeInvalid);

  // 3) 旧单激活后改新草稿进入 03，必须显示新草稿参数与 0% 待开始
  store.dispatch({ type: 'START_FLASH', robotId: 'r1' });
  for (let i = 0; i < 12; i++) {
    const j = store.getState().flashJobs.r1;
    if (!j || j.status !== 'flashing') break;
    store.dispatch({ type: 'ADVANCE_FLASH', robotId: 'r1', jobId: j.id });
  }
  store.dispatch({ type: 'COMPLETE_FLASH_TO_RUN', robotId: 'r1' });
  store.dispatch({ type: 'UPDATE_DRAFT', robotId: 'r1', params: { batchId: 'LOT-009' } });
  const flashHtml = renderFlashPage(store.getState());
  assert.ok(flashHtml.includes('LOT-009'), '03 应展示新草稿批次 LOT-009');
  assert.ok(flashHtml.includes('待开始') && flashHtml.includes('0%'), '03 应重置为待开始 0%');

  // 4) 1 号机充电恢复待命后在 04 右侧使用 16:9 充电区实景 H02.webp
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
  store.dispatch({ type: 'INJECT_MIDTRIP_LOW_BATTERY', robotId: 'r1' });
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
  store.dispatch({ type: 'CONFIRM_DELIVERY', robotId: 'r1' });
  store.dispatch({ type: 'RECOVER_CHARGING', robotId: 'r1' });
  const idleR1 = selectMonitorData(store.getState(), 'r1');
  assert.equal(idleR1.media.imageSrc, 'assets/box/H02.webp');

  // 5) 3 号机开启收空盘并在回收阶段时，步骤条包含并高亮「回收组装线空料盘」
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r3' }); // 结束初始供料
  store.dispatch({ type: 'UPDATE_DRAFT', robotId: 'r3', params: { collectEmptyTray: true } });
  store.dispatch({ type: 'START_FLASH', robotId: 'r3' });
  for (let i = 0; i < 12; i++) {
    const j = store.getState().flashJobs.r3;
    if (!j || j.status !== 'flashing') break;
    store.dispatch({ type: 'ADVANCE_FLASH', robotId: 'r3', jobId: j.id });
  }
  store.dispatch({ type: 'COMPLETE_FLASH_TO_RUN', robotId: 'r3' });
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r3' }); // feed_drop
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r3' }); // collect_tray
  const r3MonitorHtml = renderMonitorPage(store.getState());
  assert.ok(r3MonitorHtml.includes('回收组装线空料盘'), '步骤条必须显示第 3 步回收组装线空料盘');
});

test('4 段第一视角 MP4 视频全部就位且 04 监控页自动渲染 <video> 标签', async () => {
  const { VIDEO_MANIFEST } = await import('../src/data/video-manifest.js');
  for (const key of ['r1-pick', 'r1-corridor', 'r1-place', 'r2-sort']) {
    const rel = VIDEO_MANIFEST[key];
    assert.ok(rel && rel.endsWith('.mp4'), `VIDEO_MANIFEST[${key}] 应指向 mp4`);
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `缺少视频文件: ${rel}`);
    assert.ok(fs.statSync(full).size > 50_000, `视频文件异常偏小: ${rel}`);
  }
  const store = createStore();
  // 2 号机初始就在 sort_pick 阶段，应渲染 r2-sort.mp4
  store.dispatch({ type: 'SELECT_MONITOR_ROBOT', robotId: 'r2' });
  const r2Html = renderMonitorPage(store.getState());
  assert.ok(r2Html.includes('<video') && r2Html.includes('assets/pov/r2-sort.mp4'));
  // 1 号机启动搬箱后 3 个阶段分别渲染 r1-pick / r1-corridor / r1-place
  store.dispatch({ type: 'START_FLASH', robotId: 'r1' });
  for (let i = 0; i < 12; i++) {
    const j = store.getState().flashJobs.r1;
    if (!j || j.status !== 'flashing') break;
    store.dispatch({ type: 'ADVANCE_FLASH', robotId: 'r1', jobId: j.id });
  }
  store.dispatch({ type: 'COMPLETE_FLASH_TO_RUN', robotId: 'r1' });
  assert.ok(renderMonitorPage(store.getState()).includes('assets/pov/r1-pick.mp4'));
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
  assert.ok(renderMonitorPage(store.getState()).includes('assets/pov/r1-corridor.mp4'));
  store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
  assert.ok(renderMonitorPage(store.getState()).includes('assets/pov/r1-place.mp4'));
  // 异常占桌时必须立刻切回静态 E01.webp，不播视频
  store.dispatch({ type: 'INJECT_TABLE_OCCUPIED', robotId: 'r1' });
  const errHtml = renderMonitorPage(store.getState());
  assert.ok(errHtml.includes('assets/pov/E01.webp') && !errHtml.includes('<video'));
});
