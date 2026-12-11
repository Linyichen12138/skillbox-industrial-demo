import { createStore } from './app/store.js';
import { createSimulator } from './app/simulator.js';
import { ZONES } from './data/factory.js';
import { BODY_MODELS, SKILLS } from './data/catalog.js';
import { validateBindSubmission } from './domain/identity.js';
import { renderSelectPage } from './pages/select.js';
import { renderConfigurePage } from './pages/configure.js';
import { renderFlashPage } from './pages/flash.js';
import { renderMonitorPage } from './pages/monitor.js';
import { renderDevicesPage } from './pages/devices.js';
import { renderBindDialogHtml } from './ui/bind-dialog.js';
import { esc } from './ui/escape.js';

const STEPS = [
  { page: '01', num: '01', label: '选本体' },
  { page: '02', num: '02', label: '配置技能' },
  { page: '03', num: '03', label: '单盒刷入' },
  { page: '04', num: '04', label: '统一监管' },
  { page: '05', num: '05', label: '设备管理' }
];

const store = createStore();
const simulator = createSimulator(store);

const uiState = {
  commandText: '',
  showAllSkills: false,
  bindModalOpen: false,
  bindForm: { bodySn: 'IND-SORT-05', hardwareBoxId: 'SB-IND-005', zoneId: 'packing_zone' }
};

let flashScheduler = null;

function stopFlashScheduler() {
  if (flashScheduler !== null) {
    clearInterval(flashScheduler);
    flashScheduler = null;
  }
}

function syncFlashScheduler() {
  const jobs = Object.values(store.getState().flashJobs);
  const hasFlashing = jobs.some((j) => j?.status === 'flashing');
  if (!hasFlashing) {
    stopFlashScheduler();
    return;
  }
  if (flashScheduler === null) {
    flashScheduler = setInterval(() => {
      const state = store.getState();
      const active = Object.entries(state.flashJobs).filter(([, j]) => j?.status === 'flashing');
      if (!active.length) {
        stopFlashScheduler();
        return;
      }
      for (const [rid, job] of active) {
        store.dispatch({ type: 'ADVANCE_FLASH', robotId: rid, jobId: job.id });
      }
    }, 360);
  }
}

function showToast(text) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  root.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function ensureR1AtStage(targetStageId) {
  store.dispatch({ type: 'SELECT_MONITOR_ROBOT', robotId: 'r1' });

  // Do NOT hijack or clobber a user-created unstarted flash job on r1
  const pendingJob = store.getState().flashJobs.r1;
  if (pendingJob && ['flashing', 'flash_ready'].includes(pendingJob.status)) {
    return { ok: false, reason: '1 号机已有待写入或已就绪的刷入单，请先在 03 页处理后再启动演练' };
  }

  // Restore battery / charging only if actually low or charging
  const r1 = store.getState().robots.r1;
  const r1Run = store.getState().runs.r1;
  if (r1Run?.status === 'charging' || r1.charging || Object.values(r1.batteryPacks).some((p) => p.pct < 20)) {
    store.dispatch({ type: 'RECOVER_CHARGING', robotId: 'r1' });
  }
  // Only calibrate buffer_table_1 if it is currently uncalibrated (avoid bumping calibVersion unnecessarily)
  if (!store.getState().stations.buffer_table_1?.calibrated) {
    store.dispatch({ type: 'CALIBRATE_STATION', stationId: 'buffer_table_1', calibrated: true });
  }

  // Clear wait exceptions when switching drills
  let run = store.getState().runs.r1;
  if (run?.status === 'wait_table') store.dispatch({ type: 'CLEAR_TABLE_OCCUPIED', robotId: 'r1' });
  if (run?.status === 'wait_human') store.dispatch({ type: 'CLEAR_CORRIDOR_HUMAN', robotId: 'r1' });

  const targetOrder = ['pick', 'corridor', 'place_approach', 'place_done'];
  const wantedIdx = targetOrder.indexOf(targetStageId);
  run = store.getState().runs.r1;

  // Never silently auto-confirm delivery on an active user box_transfer run!
  if (targetStageId === 'return_running' && run && run.skillId === 'box_transfer' && run.status === 'running') {
    return { ok: false, reason: '1 号机当前有正在执行的搬箱单，请先推进至 P04 并手动确认满箱交付进入返程后，再演示返程受阻' };
  }
  // If r1 already has an active running trip past the requested drill stage, reject honestly instead of faking success
  if (run && run.skillId === 'box_transfer' && run.status === 'running' && wantedIdx >= 0 && run.stageIndex > wantedIdx) {
    return { ok: false, reason: `当前趟次已越过该阶段（现处「${run.stageId === 'place_done' ? '满箱落桌待确认' : '放箱阶段'}」），请先确认交付或重置演示` };
  }
  if (run && run.skillId === 'box_transfer' && run.status === 'return_running' && targetStageId !== 'return_running') {
    return { ok: false, reason: '当前已进入返程阶段，请先推进完成返程或重置演示' };
  }

  const isIdleOrFinished = !run || run.status === 'completed' ||
    (run.status === 'return_done' && run.tripSeq >= (run.snapshot?.params?.tripCount || 1));

  if (isIdleOrFinished) {
    const prevJobId = store.getState().flashJobs.r1?.id;
    store.dispatch({ type: 'SELECT_SKILL', robotId: 'r1', skillId: 'box_transfer' });
    store.dispatch({ type: 'UPDATE_DRAFT', robotId: 'r1', params: { targetStationId: 'buffer_table_1', carrySpeed: 0.35 } });
    store.dispatch({ type: 'START_FLASH', robotId: 'r1' });
    const createdJob = store.getState().flashJobs.r1;
    if (!createdJob || createdJob.id === prevJobId || createdJob.status !== 'flashing') {
      return { ok: false, reason: '无法为 1 号机创建演练任务，请检查当前设备状态' };
    }
    for (let i = 0; i < 12; i++) {
      const job = store.getState().flashJobs.r1;
      if (!job || job.id !== createdJob.id || job.status !== 'flashing') break;
      store.dispatch({ type: 'ADVANCE_FLASH', robotId: 'r1', jobId: createdJob.id });
    }
    const readyJob = store.getState().flashJobs.r1;
    if (!readyJob || readyJob.id !== createdJob.id || readyJob.status !== 'flash_ready') {
      return { ok: false, reason: readyJob?.reason || '演练任务刷入复核未通过' };
    }
    store.dispatch({ type: 'START_RUN', robotId: 'r1', jobId: createdJob.id });
  } else if (run?.status === 'return_done' && run.tripSeq < (run.snapshot?.params?.tripCount || 1)) {
    store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
  }

  for (let guard = 0; guard < 6; guard++) {
    run = store.getState().runs.r1;
    if (!run || run.status !== 'running') break;
    if (targetStageId === 'return_running') {
      if (run.stageId === 'place_done') {
        store.dispatch({ type: 'CONFIRM_DELIVERY', robotId: 'r1' });
        break;
      }
      store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
    } else if (wantedIdx >= 0 && run.stageIndex < wantedIdx) {
      store.dispatch({ type: 'ADVANCE_STAGE', robotId: 'r1' });
    } else {
      break;
    }
  }

  const finalRun = store.getState().runs.r1;
  if (targetStageId === 'return_running') {
    return finalRun?.status === 'return_running' ? { ok: true } : { ok: false, reason: '当前无法切入返程阶段' };
  }
  return finalRun?.status === 'running' && finalRun.stageId === targetStageId
    ? { ok: true }
    : { ok: false, reason: '当前作业阶段不支持该项现场演练' };
}

function buildBindPreview(state) {
  const res = validateBindSubmission(state, uiState.bindForm);
  if (res.status === 'ok' || res.status === 'existing') {
    const model = BODY_MODELS[res.modelId];
    return {
      status: res.status,
      model,
      message: res.status === 'existing'
        ? `与已在线设备「${state.robots[res.robotId]?.name}」完全一致，不会重复建档。`
        : `自动匹配 ${model.toolLabel}，支持部署至所选车间。`,
      unlockedSkills: model.allowedSkills.map((id) => `${SKILLS[id].indexLabel} ${SKILLS[id].name}`)
    };
  }
  return { status: res.status, message: res.reason };
}

function renderTopbar(state) {
  const stepsHtml = STEPS.map((st, idx) => `
    ${idx > 0 ? '<span class="step-sep" aria-hidden="true"></span>' : ''}
    <button type="button" class="step-btn ${state.page === st.page ? 'is-active' : ''}"
      data-action="nav" data-page="${st.page}">
      <span class="step-num">${st.num}</span>
      <span>${st.label}</span>
    </button>`).join('');

  return `
    <div class="brand">
      <div class="brand-mark" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
          <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2"></polygon>
          <circle cx="12" cy="12" r="3"></circle>
        </svg>
      </div>
      <span class="brand-title">SkillBox 工业版</span>
      <span class="brand-sub">智能手机无人工厂多机器人监管</span>
    </div>
    <nav class="stepper" aria-label="主流程导航">${stepsHtml}</nav>
    <div class="topbar-right">
      <span class="sys-pill"><i class="dot is-ok"></i>系统在线</span>
      <button type="button" class="btn ghost" data-action="reset-demo">重置演示</button>
    </div>`;
}

function render(_state, lastAction) {
  const state = store.getState();
  syncFlashScheduler();

  // Protect active form inputs on 01/02/05 from background ADVANCE_FLASH full-DOM teardown
  const isBgFlashTick = lastAction?.type === 'ADVANCE_FLASH' && state.page !== '03';
  if (isBgFlashTick) return;

  const topbar = document.getElementById('topbar');
  const root = document.getElementById('page-root');
  const modalRoot = document.getElementById('modal-root');

  topbar.innerHTML = renderTopbar(state);

  if (state.page === '01') root.innerHTML = renderSelectPage(state, uiState);
  else if (state.page === '02') root.innerHTML = renderConfigurePage(state, uiState);
  else if (state.page === '03') root.innerHTML = renderFlashPage(state);
  else if (state.page === '04') root.innerHTML = renderMonitorPage(state);
  else root.innerHTML = renderDevicesPage(state);

  modalRoot.innerHTML = renderBindDialogHtml({
    open: uiState.bindModalOpen,
    form: uiState.bindForm,
    preview: uiState.bindModalOpen ? buildBindPreview(state) : null,
    zones: ZONES
  });
}

function handleAction(actionEl) {
  const action = actionEl.dataset.action;
  const state = store.getState();
  const rid = actionEl.dataset.robotId || state.selectedRobotId;

  switch (action) {
    case 'nav':
      store.dispatch({ type: 'NAVIGATE', page: actionEl.dataset.page });
      break;
    case 'reset-demo':
      stopFlashScheduler();
      uiState.commandText = '';
      uiState.showAllSkills = false;
      uiState.bindModalOpen = false;
      store.dispatch({ type: 'RESET_DEMO' });
      showToast('已重置为初始交班状态');
      break;
    case 'select-robot':
      store.dispatch({ type: 'SELECT_ROBOT', robotId: rid });
      break;
    case 'select-monitor-robot':
      store.dispatch({ type: 'SELECT_MONITOR_ROBOT', robotId: rid });
      break;
    case 'select-skill':
      store.dispatch({ type: 'SELECT_SKILL', robotId: state.selectedRobotId, skillId: actionEl.dataset.skillId });
      break;
    case 'toggle-all-skills':
      uiState.showAllSkills = !uiState.showAllSkills;
      render();
      break;
    case 'apply-preset':
      store.dispatch({ type: 'APPLY_QUICK_PRESET', robotId: state.selectedRobotId, presetId: actionEl.dataset.presetId });
      showToast('已填充快捷任务草稿');
      break;
    case 'apply-natural-cmd': {
      const box = document.querySelector('[data-role="natural-input"]');
      const text = box ? box.value : uiState.commandText;
      uiState.commandText = text;
      const before = store.getState();
      const after = store.dispatch({ type: 'APPLY_NATURAL_COMMAND', robotId: state.selectedRobotId, text });
      showToast(after !== before ? '已解析指令并更新草稿' : '未识别到有效变更（搬运趟数须为正整数）');
      break;
    }
    case 'go-configure':
      store.dispatch({ type: 'NAVIGATE', page: '02' });
      break;
    case 'jump-monitor-current':
      store.dispatch({ type: 'SELECT_MONITOR_ROBOT', robotId: state.selectedRobotId });
      store.dispatch({ type: 'NAVIGATE', page: '04' });
      break;
    case 'toggle-draft-field': {
      const key = actionEl.dataset.draftField;
      const cur = Boolean(state.drafts[state.selectedRobotId]?.params?.[key]);
      store.dispatch({ type: 'UPDATE_DRAFT', robotId: state.selectedRobotId, params: { [key]: !cur } });
      break;
    }
    case 'apply-u03-block':
      store.dispatch({ type: 'APPLY_U03_BLOCK_DEMO' });
      showToast('已加载 U03 双阻断演示：电量 18% + 2 号台未标定');
      break;
    case 'fix-u03-battery':
      store.dispatch({ type: 'FIX_U03_BATTERY' });
      showToast('1 号机左副电池已恢复至 86%');
      break;
    case 'fix-u03-station':
      store.dispatch({ type: 'FIX_U03_STATION' });
      showToast('成品暂存 2 号放箱台标定已校验通过');
      break;
    case 'confirm-flash':
    case 'start-flash-now': {
      const draft = state.drafts[state.selectedRobotId];
      const next = store.dispatch({ type: 'START_FLASH', robotId: state.selectedRobotId, draftRev: draft?.rev });
      const job = next.flashJobs[state.selectedRobotId];
      if (job?.status === 'flashing') {
        store.dispatch({ type: 'NAVIGATE', page: '03' });
        syncFlashScheduler();
      } else {
        showToast('预检未通过，已拦截刷入');
      }
      break;
    }
    case 'step-flash-fast': {
      const job = state.flashJobs[state.selectedRobotId];
      if (job?.status === 'flashing') {
        store.dispatch({ type: 'ADVANCE_FLASH', robotId: state.selectedRobotId, jobId: job.id });
      }
      break;
    }
    case 'activate-to-monitor': {
      const ridCur = state.selectedRobotId;
      const job = state.flashJobs[ridCur];
      if (job?.status === 'flash_ready') {
        const next = store.dispatch({ type: 'COMPLETE_FLASH_TO_RUN', robotId: ridCur, jobId: job.id });
        const updatedJob = next.flashJobs[ridCur];
        if (next.page === '04' && updatedJob?.status === 'activated') {
          showToast('单盒写入已生效，进入统一监管大屏');
        } else {
          showToast(updatedJob?.reason ? `启动前复核未通过：${updatedJob.reason}` : '启动前复核未通过，请返回检查');
        }
      }
      break;
    }
    case 'set-role-view':
      store.dispatch({ type: 'SET_ROLE_VIEW', roleView: actionEl.dataset.roleView });
      break;
    case 'advance-stage':
      store.dispatch({ type: 'ADVANCE_STAGE', robotId: state.monitorRobotId });
      break;
    case 'confirm-delivery':
      store.dispatch({ type: 'CONFIRM_DELIVERY', robotId: state.monitorRobotId });
      showToast('已确认满箱交付（+1 箱），开始返程');
      break;
    case 'retry-return':
      store.dispatch({ type: 'RETRY_RETURN', robotId: state.monitorRobotId });
      showToast('已发起返程重试（不重复计交付）');
      break;
    case 'recover-charging':
      store.dispatch({ type: 'RECOVER_CHARGING', robotId: state.monitorRobotId });
      showToast('全部电池包已恢复至 86%，设备解除停靠');
      break;
    case 'quick-start-r1-trip': {
      const res = ensureR1AtStage('pick');
      showToast(res.ok ? '1 号搬箱机已开始新趟取箱' : res.reason);
      break;
    }
    case 'drill-table-occupied': {
      const res = ensureR1AtStage('place_approach');
      if (!res.ok) { showToast(res.reason); break; }
      const next = store.dispatch({ type: 'INJECT_TABLE_OCCUPIED', robotId: 'r1' });
      showToast(next.runs.r1?.status === 'wait_table' ? '触发 0x8F27：放箱桌占满，已原地等待' : '当前阶段无法触发放箱桌占满');
      break;
    }
    case 'clear-table-occupied':
      store.dispatch({ type: 'CLEAR_TABLE_OCCUPIED', robotId: state.monitorRobotId });
      store.dispatch({ type: 'ADVANCE_STAGE', robotId: state.monitorRobotId });
      showToast('旧箱已挪走，机器人自动恢复落箱至 P04');
      break;
    case 'drill-corridor-human': {
      const res = ensureR1AtStage('corridor');
      if (!res.ok) { showToast(res.reason); break; }
      const next = store.dispatch({ type: 'INJECT_CORRIDOR_HUMAN', robotId: 'r1' });
      showToast(next.runs.r1?.status === 'wait_human' ? '触发 0x8F19：通道检测到人员，已原地礼让' : '当前阶段无法触发通道礼让');
      break;
    }
    case 'clear-corridor-human':
      store.dispatch({ type: 'CLEAR_CORRIDOR_HUMAN', robotId: state.monitorRobotId });
      showToast('人员已离开通道，机器人自动恢复前行');
      break;
    case 'drill-return-fault': {
      const res = ensureR1AtStage('return_running');
      if (!res.ok) { showToast(res.reason); break; }
      const next = store.dispatch({ type: 'INJECT_RETURN_FAULT', robotId: 'r1' });
      showToast(next.runs.r1?.status === 'return_fault' ? '满箱已送达（+1 箱），返程阶段模拟受阻' : '当前无法触发返程受阻');
      break;
    }
    case 'drill-midtrip-low-battery': {
      const res = ensureR1AtStage('corridor');
      if (!res.ok) { showToast(res.reason); break; }
      const next = store.dispatch({ type: 'INJECT_MIDTRIP_LOW_BATTERY', robotId: 'r1' });
      showToast(next.runs.r1?.lowBatteryFinish ? '途中电量跌至 18%：将先把当前满箱送达落桌，再去充电' : '当前阶段未持箱，无法触发途中低电演练');
      break;
    }
    case 'set-devices-view':
      store.dispatch({ type: 'SET_DEVICES_VIEW', devicesView: actionEl.dataset.devicesView });
      break;
    case 'device-go-config':
      store.dispatch({ type: 'SELECT_ROBOT', robotId: rid });
      store.dispatch({ type: 'NAVIGATE', page: '02' });
      break;
    case 'device-go-monitor':
      store.dispatch({ type: 'SELECT_MONITOR_ROBOT', robotId: rid });
      store.dispatch({ type: 'NAVIGATE', page: '04' });
      break;
    case 'open-bind-modal':
      uiState.bindModalOpen = true;
      render();
      break;
    case 'close-bind-modal':
      uiState.bindModalOpen = false;
      render();
      break;
    case 'close-bind-backdrop':
      uiState.bindModalOpen = false;
      render();
      break;
    case 'fill-bind-example': {
      const ex = actionEl.dataset.example;
      if (ex === 'valid') uiState.bindForm = { bodySn: 'IND-SORT-05', hardwareBoxId: 'SB-IND-005', zoneId: 'packing_zone' };
      else if (ex === 'unknown') uiState.bindForm = { bodySn: 'UNKNOWN-999', hardwareBoxId: 'SB-IND-009', zoneId: 'packing_zone' };
      else uiState.bindForm = { bodySn: 'FMC3-2026-01', hardwareBoxId: 'SB-IND-005', zoneId: 'charging_zone' };
      render();
      break;
    }
    case 'submit-bind-modal': {
      const beforeCount = Object.keys(store.getState().robots).length;
      const next = store.dispatch({ type: 'BIND_NEW_DEVICE', ...uiState.bindForm });
      const res = next.lastBindResult;
      if (res?.status === 'ok') {
        uiState.bindModalOpen = false;
        store.dispatch({ type: 'SELECT_ROBOT', robotId: res.robotId });
        showToast(`新设备已上线（共 ${Object.keys(next.robots).length} 台）`);
      } else if (res?.status === 'existing') {
        uiState.bindModalOpen = false;
        showToast('该铭牌与外挂盒已绑定，保持原设备记录');
      } else if (Object.keys(next.robots).length === beforeCount) {
        showToast(res?.reason || '绑定校验未通过');
      }
      render();
      break;
    }
  }
}

document.addEventListener('click', (event) => {
  if (event.target.matches('[data-action="close-bind-backdrop"]')) {
    handleAction(event.target);
    return;
  }
  const el = event.target.closest('[data-action]');
  if (!el || el.dataset.action === 'close-bind-backdrop') return;
  handleAction(el);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && uiState.bindModalOpen) {
    uiState.bindModalOpen = false;
    render();
    return;
  }
  if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('.map-pin-group')) {
    event.preventDefault();
    handleAction(event.target.closest('.map-pin-group'));
  }
});

document.addEventListener('change', (event) => {
  const target = event.target;
  if (target.dataset.draftField) {
    const state = store.getState();
    store.dispatch({
      type: 'UPDATE_DRAFT',
      robotId: state.selectedRobotId,
      params: { [target.dataset.draftField]: target.value }
    });
  } else if (target.dataset.bindField) {
    uiState.bindForm[target.dataset.bindField] = target.value;
    render();
  }
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (target.dataset.role === 'natural-input') {
    uiState.commandText = target.value;
  } else if (target.dataset.bindField && target.tagName === 'INPUT') {
    const start = target.selectionStart;
    const end = target.selectionEnd;
    const field = target.dataset.bindField;
    uiState.bindForm[field] = target.value;
    render();
    const restored = document.querySelector(`[data-bind-field="${field}"]`);
    if (restored) {
      restored.focus();
      try { restored.setSelectionRange(start, end); } catch { /* ignore */ }
    }
  }
});

// Expose read-only debug hooks for smoke tests (never mutates business counters directly)
window.__SKILLBOX_INDUSTRIAL__ = { store, simulator };

store.subscribe(render);
render();
