import { selectFloorplanData, selectMonitorData, selectShiftMetrics } from '../app/selectors.js';
import { renderFloorplanHtml } from '../ui/floorplan.js';
import { renderPovPlayerHtml } from '../ui/pov-player.js';
import { esc, toneClass } from '../ui/escape.js';

export function renderMonitorPage(state) {
  const monitor = selectMonitorData(state, state.monitorRobotId);
  const floorplan = selectFloorplanData(state);
  const metrics = selectShiftMetrics(state);
  const { robot, model, run, skill, media, roleView } = monitor;

  const stages = skill?.stages || [];
  const isCarrier = run?.skillId === 'box_transfer';
  const isLineFeedWithCollect = run?.skillId === 'line_feed' && Boolean(run.snapshot?.params?.collectEmptyTray);
  const waitingDelivery = isCarrier && run.status === 'running' && run.stageId === 'place_done';
  const isReturning = isCarrier && (run.status === 'return_running' || run.status === 'return_fault' || run.status === 'return_done');

  const stageNodesHtml = stages
    .map((st, idx) => {
      const done = isReturning || run?.status === 'completed' || run?.status === 'charging' ||
        (isLineFeedWithCollect && run?.stageId === 'collect_tray') ||
        (run && idx < run.stageIndex);
      const active = !done && run && idx === run.stageIndex;
      return `
        <div class="stage-node ${done ? 'is-done' : active ? 'is-active' : ''}">
          <span style="font-size:11px;color:var(--text-muted);">步骤 ${idx + 1}</span>
          <strong style="font-size:12.5px;">${esc(st.label)}</strong>
        </div>`;
    })
    .join('') + (isLineFeedWithCollect ? `
      <div class="stage-node ${run.status === 'completed' ? 'is-done' : run.stageId === 'collect_tray' ? 'is-active' : ''}">
        <span style="font-size:11px;color:var(--text-muted);">步骤 ${stages.length + 1}</span>
        <strong style="font-size:12.5px;">回收组装线空料盘</strong>
      </div>` : '') + (isCarrier ? `
      <div class="stage-node ${run.status === 'return_done' || run.status === 'charging' ? 'is-done' : run.status === 'return_running' || run.status === 'return_fault' ? 'is-active' : ''}">
        <span style="font-size:11px;color:var(--text-muted);">返程收尾</span>
        <strong style="font-size:12.5px;">${run.status === 'return_fault' ? '返程受阻待处置' : run.snapshot.params.returnEmptyBox ? '带空箱返程' : '空手返程'}</strong>
      </div>` : '');

  let clearAction = '';
  if (run?.status === 'wait_table') clearAction = 'clear-table-occupied';
  else if (run?.status === 'wait_human') clearAction = 'clear-corridor-human';

  const povHtml = renderPovPlayerHtml(media, {
    robotName: robot.name,
    roleView,
    onExceptionAction: clearAction
  });

  // Action controls for current robot run
  const runActionBtns = [];
  const hasRemainingTrips = isCarrier && run?.status === 'return_done' && run.tripSeq < (run.snapshot?.params?.tripCount || 1);
  if (waitingDelivery) {
    runActionBtns.push(`<button type="button" class="btn ok sm" data-action="confirm-delivery">✓ 确认满箱放稳交付（+1 箱）</button>`);
  } else if (run?.status === 'return_fault') {
    runActionBtns.push(`<button type="button" class="btn warn sm" data-action="retry-return">重试返程回位（不重复计交付）</button>`);
  } else if (hasRemainingTrips) {
    runActionBtns.push(`<button type="button" class="btn primary sm" data-action="advance-stage">开始下一趟（第 ${run.tripSeq + 1}/${run.snapshot.params.tripCount} 趟）→</button>`);
  } else if (run && ['running', 'return_running'].includes(run.status)) {
    runActionBtns.push(`<button type="button" class="btn primary sm" data-action="advance-stage">推进下一阶段 →</button>`);
  } else if (robot.id === 'r1' && (!run || run.status === 'return_done' || run.status === 'completed')) {
    runActionBtns.push(`<button type="button" class="btn primary sm" data-action="quick-start-r1-trip">启动 1 号新趟搬箱演练</button>`);
  } else if (run?.status === 'charging') {
    runActionBtns.push(`<button type="button" class="btn ok sm" data-action="recover-charging">充满解除停靠（全电池 86%）</button>`);
  }

  // Role card: worker concise vs maintenance engineering details
  const workerNextText = run?.status === 'wait_table'
    ? '放箱桌上有旧箱子：请将旧箱移走，机器人检测到桌面空置后会自动继续放箱，无需手动按重启。'
    : run?.status === 'wait_human'
      ? '主通道检测到人员靠近：机器人已原地礼让，人员离开通道后自动继续前行。'
      : run?.status === 'return_fault'
        ? '本趟满箱已确认送达成品暂存库，但返程途中受阻，请通知维护人员检查后点「重试返程」。'
        : waitingDelivery
          ? '满箱已平稳落桌、双钩已退开（P04），请确认交付回执后自动开始返程。'
          : run?.lowBatteryFinish
            ? '检测到电池包低于 20%：正在先把手里这箱放稳入库，随后自动回左下充电位停靠。'
            : `${robot.name} 正在「${monitor.zone?.name || '对应车间'}」正常执行：${monitor.statusShort}。`;

  const batteryText = model.mobility === 'fixed'
    ? '固定工位市电（在线）'
    : Object.entries(robot.batteryPacks || {}).map(([k, p]) => `${k === 'main' ? '主电' : k === 'left' ? '左副' : k === 'right' ? '右副' : '副电'} ${p.pct}%`).join(' / ');

  const roleCardHtml = roleView === 'worker'
    ? `
      <div class="role-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <strong style="font-size:13.5px;">产线工人指引</strong>
          <span class="pill ${toneClass(monitor.tone)}">${esc(monitor.statusShort)}</span>
        </div>
        <div style="font-size:13px;color:var(--text-primary);">${esc(workerNextText)}</div>
      </div>`
    : `
      <div class="role-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <strong style="font-size:13.5px;">维护工程师技术详情（只读观测）</strong>
          <span class="pill mono">${esc(media.alertCode || '0x8F00 正常')}</span>
        </div>
        <div class="maint-grid">
          <div class="maint-cell"><span style="color:var(--text-muted);">铭牌 / 外挂盒：</span><span class="mono">${esc(robot.bodySn)} / ${esc(robot.hardwareBoxId)}</span></div>
          <div class="maint-cell"><span style="color:var(--text-muted);">电源明细：</span><span class="mono">${esc(batteryText)}</span></div>
          <div class="maint-cell"><span style="color:var(--text-muted);">持箱与状态：</span>${run?.holdingLoad ? '持箱中（限速 ≤0.40 m/s）' : '空载'} · ${esc(run?.status || 'idle')}</div>
          <div class="maint-cell"><span style="color:var(--text-muted);">地图 / 绑定版本：</span><span class="mono">${esc(floorplan.mapVersion)} · v${robot.bindingVersion}</span></div>
        </div>
      </div>`;

  return `
    <div class="monitor-wrap">
      <section class="panel kpi-strip">
        <div class="kpi-metrics">
          <div class="kpi-item">
            <span class="kpi-label">满箱送达（实收交付）</span>
            <span class="kpi-val">${metrics.boxesDelivered}<small>箱</small></span>
          </div>
          <div class="kpi-item">
            <span class="kpi-label">返程成功 / 返程异常</span>
            <span class="kpi-val">${metrics.returnSuccess} <small>/</small> <span style="color:${metrics.returnFaults ? 'var(--danger)' : 'var(--text-secondary)'};">${metrics.returnFaults}</span></span>
          </div>
          <div class="kpi-item">
            <span class="kpi-label">手机分拣装盒</span>
            <span class="kpi-val">${metrics.phonesSorted}<small>台</small></span>
          </div>
          <div class="kpi-item">
            <span class="kpi-label">产线补料 / 检测上下料</span>
            <span class="kpi-val">${metrics.traysFed} <small>盘 /</small> ${metrics.testsCompleted} <small>台</small></span>
          </div>
          <div class="kpi-item">
            <span class="kpi-label">平均单趟节拍</span>
            <span class="kpi-val">${metrics.avgCycleSec ? `${metrics.avgCycleSec}` : '--'}<small>秒/箱</small></span>
          </div>
        </div>
        <div class="seg" role="tablist" aria-label="监管视角切换">
          <button type="button" class="seg-btn ${roleView === 'worker' ? 'is-active' : ''}" data-action="set-role-view" data-role-view="worker">产线工人</button>
          <button type="button" class="seg-btn ${roleView === 'maint' ? 'is-active' : ''}" data-action="set-role-view" data-role-view="maint">维护工程师</button>
        </div>
      </section>

      <div class="monitor-split">
        <section class="panel col-panel">
          <div class="col-head">
            <h2>全厂统一总览 · 6 空间实时地图</h2>
            <span class="pill is-ok">点选地图切换右侧视角</span>
          </div>
          ${renderFloorplanHtml(floorplan, { pinAction: 'select-monitor-robot' })}
        </section>

        <section class="panel col-panel">
          <div class="col-head">
            <div>
              <h2>${esc(robot.name)} · 实时第一视角</h2>
              <span class="sub">${esc(monitor.zone?.name || '工厂区域')} · ${esc(skill ? `${skill.indexLabel} ${skill.name}` : '待命')}</span>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              ${runActionBtns.join('')}
            </div>
          </div>

          ${povHtml}

          <div class="stage-stepper">${stageNodesHtml}</div>

          ${roleCardHtml}

          <div class="drill-bar">
            <span style="font-size:12px;color:var(--text-secondary);font-weight:600;">现场状况演练（1 号搬箱机）：</span>
            <div class="drill-btns">
              <button type="button" class="btn sm warn" data-action="drill-table-occupied">放箱桌占满 (0x8F27 · E01)</button>
              <button type="button" class="btn sm warn" data-action="drill-corridor-human">通道有人礼让 (0x8F19)</button>
              <button type="button" class="btn sm danger" data-action="drill-return-fault">满箱已送达 · 返程受阻</button>
              <button type="button" class="btn sm danger" data-action="drill-midtrip-low-battery">持箱途中低电 (&lt;20%)</button>
            </div>
          </div>
        </section>
      </div>
    </div>`;
}
