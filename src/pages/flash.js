import { SKILLS } from '../data/catalog.js';
import { FLASH_STAGES } from '../domain/flash.js';
import { selectAssessment, selectRobotSummary } from '../app/selectors.js';
import { esc } from '../ui/escape.js';

export function renderFlashPage(state) {
  const summary = selectRobotSummary(state, state.selectedRobotId);
  const assessment = selectAssessment(state, state.selectedRobotId);
  const rawJob = state.flashJobs[state.selectedRobotId];
  const isActiveJob = Boolean(rawJob && rawJob.status !== 'activated');
  const job = isActiveJob ? rawJob : null;

  const boxId = job?.snapshot?.hardwareBoxId || summary.hardwareBoxId;
  const skill = SKILLS[job?.snapshot?.skillId || summary.draft.skillId];
  const params = job?.snapshot?.params || summary.draft.params;

  const isFailed = job?.status === 'flash_failed';
  const isReady = job?.status === 'flash_ready';
  const isFlashing = job?.status === 'flashing';
  const percent = job ? job.percent : 0;
  const activeIdx = job ? job.stageIndex : -1;

  const pulseCls = isFailed ? 'is-failed' : isReady ? 'is-done' : '';

  const stepsHtml = FLASH_STAGES.map((label, idx) => {
    const done = job && (isReady || idx < activeIdx);
    const active = isFlashing && idx === activeIdx;
    const badge = isFailed && idx === activeIdx
      ? '<span class="pill is-danger">复核阻断</span>'
      : done
        ? '<span class="pill is-ok">已完成</span>'
        : active
          ? `<span class="pill is-accent mono">${percent}%</span>`
          : '<span class="pill">待执行</span>';
    return `
      <div class="flash-step ${done ? 'is-done' : active ? 'is-active' : ''}">
        <span style="display:flex;align-items:center;gap:10px;font-weight:600;">
          <span class="step-num">${idx + 1}</span>
          <span>${esc(label)}</span>
        </span>
        ${badge}
      </div>`;
  }).join('');

  const summaryBits = [
    skill ? `${skill.indexLabel} ${skill.name}` : '',
    params.sourceStationId && state.stations[params.sourceStationId] ? `起点：${state.stations[params.sourceStationId].name}` : '',
    params.targetStationId && state.stations[params.targetStationId] ? `终点：${state.stations[params.targetStationId].name}` : '',
    params.returnEmptyBox ? '返程顺路带空箱' : '',
    params.toteId ? `周转箱 ${params.toteId}` : '',
    params.batchId ? `批次 ${params.batchId}` : ''
  ].filter(Boolean);

  let actionBlock = '';
  if (!job || job.status === 'activated') {
    actionBlock = `
      <button type="button" class="btn primary full" data-action="start-flash-now" ${assessment.canFlash ? '' : 'disabled'}>
        ${assessment.canFlash ? `开始向 ${esc(boxId)} 写入技能包` : '当前设备预检未通过，请返回 02 处理'}
      </button>
      <button type="button" class="btn ghost full" data-action="nav" data-page="02">返回 02 调整配置</button>`;
  } else if (isFlashing) {
    actionBlock = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <button type="button" class="btn primary" data-action="step-flash-fast">推进写入进度</button>
        <button type="button" class="btn ghost" data-action="nav" data-page="02">返回配置（不中断写入）</button>
      </div>`;
  } else if (job.status === 'flash_ready') {
    actionBlock = `
      <button type="button" class="btn primary full" data-action="activate-to-monitor">
        写入就绪 · 启动任务并进入 04 统一监管 →
      </button>
      <button type="button" class="btn ghost full" data-action="nav" data-page="02">留在配置页调整其他设备</button>`;
  } else if (isFailed) {
    actionBlock = `
      <div class="check-row is-block">
        <span>✕ 刷入复核失败：${esc(job.reason)}</span>
      </div>
      <button type="button" class="btn primary full" data-action="nav" data-page="02">返回 02 修复问题后重刷</button>`;
  }

  return `
    <div class="flash-grid">
      <section class="flash-hero">
        <div class="flash-hero-frame">
          <img src="assets/box/H01.webp" alt="工业版 SkillBox 机背外挂控制盒特写" />
          <div class="box-pulse ${pulseCls}" aria-hidden="true"></div>
        </div>
        <div class="flash-overlay-meta">
          <div style="color:#F3F4F8;font-weight:650;">单盒精准目标：${esc(summary.name)}</div>
          <div class="mono" style="margin-top:2px;">铭牌 ${esc(summary.bodySn)} · 外挂盒 ${esc(boxId)} · 地图 ${esc(job?.snapshot?.mapVersion || 'v2.3.1')}</div>
        </div>
      </section>

      <aside class="panel col-panel">
        <div class="col-head">
          <h2>${esc(summary.name)} · <span class="mono">${esc(boxId)}</span></h2>
          <span class="pill ${isFailed ? 'is-danger' : isReady ? 'is-ok' : 'is-accent'}">
            ${isFailed ? '刷入阻断' : isReady ? '已就绪' : isFlashing ? '写入中' : '待开始'}
          </span>
        </div>

        <div class="flash-steps">${stepsHtml}</div>

        <div class="card" style="padding:12px 14px;display:flex;flex-direction:column;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:12.5px;color:var(--text-secondary);">单盒写入总进度（100% 仅代表写入就绪）</span>
            <span class="mono" style="font-size:18px;font-weight:700;color:var(--accent);">${percent}%</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${isFailed ? 'is-danger' : isReady ? 'is-ok' : ''}" style="width:${percent}%;"></div>
          </div>
        </div>

        <div class="card" style="padding:12px 14px;">
          <p class="section-label">冻结快照参数摘要（切机或改草稿均不影响本次写入）</p>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${summaryBits.map((b) => `<span class="pill">${esc(b)}</span>`).join('')}
          </div>
        </div>

        <div style="margin-top:auto;display:flex;flex-direction:column;gap:8px;">
          ${actionBlock}
        </div>
      </aside>
    </div>`;
}
