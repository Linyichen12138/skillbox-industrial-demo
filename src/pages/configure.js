import { BODY_MODELS, CAPABILITY_MATRIX, SKILL_ORDER, SKILLS } from '../data/catalog.js';
import { selectAllRobots, selectAssessment } from '../app/selectors.js';
import { renderRobotStageHtml } from '../ui/robot-stage.js';
import { esc, toneClass } from '../ui/escape.js';

export function renderConfigurePage(state, uiState) {
  const robots = selectAllRobots(state);
  const assessment = selectAssessment(state, state.selectedRobotId);
  const { robot, model, skill, params, canFlash, checks, blockers, actionImage, toolLabel } = assessment;

  const listHtml = robots
    .map((item) => {
      const isSelected = item.id === robot.id;
      return `
        <button type="button" class="robot-item ${isSelected ? 'is-selected' : ''}"
          data-action="select-robot" data-robot-id="${esc(item.id)}">
          <img class="robot-avatar" src="${esc(item.model.avatarImage)}" alt="${esc(item.name)}" />
          <div class="robot-item-meta">
            <div class="robot-item-top">
              <span class="robot-item-name">${esc(item.name)}</span>
              <i class="dot ${toneClass(item.tone)}" title="${esc(item.statusShort)}"></i>
            </div>
            <div class="robot-item-sub">
              <span>${esc(item.model.mobilityLabel)}</span>
              <span>·</span>
              <span>${esc(item.zone?.name || '车间')}</span>
            </div>
            <div><span class="pill ${toneClass(item.tone)}">${esc(item.statusShort)}</span></div>
          </div>
        </button>`;
    })
    .join('');

  const showAllSkills = uiState.showAllSkills === true;
  const visibleSkillIds = showAllSkills ? SKILL_ORDER : model.allowedSkills;
  const skillButtonsHtml = visibleSkillIds
    .map((skillId) => {
      const sk = SKILLS[skillId];
      const cell = CAPABILITY_MATRIX[model.id][skillId];
      const isActive = skill?.id === skillId;
      return `
        <button type="button" class="skill-chip ${isActive ? 'is-active' : ''} ${cell.allowed ? '' : 'is-blocked'}"
          data-action="select-skill" data-skill-id="${esc(skillId)}">
          <span class="skill-chip-title">
            <span>${esc(sk.indexLabel)} ${esc(sk.name)}</span>
            <span class="pill ${cell.allowed ? 'is-ok' : 'is-danger'}">${cell.allowed ? '支持' : '禁止'}</span>
          </span>
          <span class="skill-chip-desc">${esc(cell.allowed ? sk.shortDesc : cell.reason)}</span>
        </button>`;
    })
    .join('');

  const fieldsHtml = (skill?.fields || [])
    .filter((f) => !f.visibleWhen || Boolean(params[f.visibleWhen]))
    .map((f) => {
      const val = params[f.key];
      let ctrlHtml = '';
      if (f.type === 'select') {
        const opts = f.options
          .map((opt) => {
            const st = state.stations[opt.value];
            const tag = st && !st.calibrated ? '（未标定）' : '';
            return `<option value="${esc(opt.value)}" ${val === opt.value ? 'selected' : ''}>${esc(opt.label + tag)}</option>`;
          })
          .join('');
        ctrlHtml = `<select class="field-select" data-draft-field="${esc(f.key)}">${opts}</select>`;
      } else if (f.type === 'checkbox') {
        ctrlHtml = `
          <span style="font-size:12px;color:${val ? 'var(--accent)' : 'var(--text-muted)'};">${val ? '已开启' : '关闭'}</span>
          <button type="button" role="switch" aria-checked="${val ? 'true' : 'false'}"
            class="switch-btn ${val ? 'is-on' : ''}" data-action="toggle-draft-field" data-draft-field="${esc(f.key)}"></button>`;
      } else if (f.type === 'number') {
        ctrlHtml = `<input type="number" class="field-input mono" data-draft-field="${esc(f.key)}"
          step="${esc(f.step || 1)}" min="${esc(f.min ?? 0)}" value="${esc(val ?? '')}" />`;
      } else {
        ctrlHtml = `<input type="text" class="field-input mono" data-draft-field="${esc(f.key)}" value="${esc(val ?? '')}" />`;
      }
      return `
        <div class="param-row">
          <span class="param-label">${esc(f.label)}</span>
          <span class="param-control">${ctrlHtml}</span>
        </div>`;
    })
    .join('');

  const checksHtml = checks
    .map((c) => {
      let fixBtn = '';
      if (!c.ok && c.id === 'power' && robot.id === 'r1') {
        fixBtn = `<button type="button" class="btn sm ok" data-action="fix-u03-battery">恢复左副电量</button>`;
      } else if (!c.ok && c.id === 'targetStationId' && params.targetStationId === 'buffer_table_2') {
        fixBtn = `<button type="button" class="btn sm ok" data-action="fix-u03-station">标定 2 号台</button>`;
      }
      return `
        <div class="check-row ${c.ok ? 'is-pass' : 'is-block'}">
          <span>${c.ok ? '✓' : '✕'} <strong>${esc(c.label)}</strong>${c.reason ? `：${esc(c.reason)}` : ' · 通过'}</span>
          ${fixBtn}
        </div>`;
    })
    .join('');

  const stageImgSrc = actionImage || model.idleImage;
  const stageHtml = renderRobotStageHtml({
    title: '配置技能与刷入前预检',
    subtitle: `${robot.name} · 铭牌 ${robot.bodySn} · 外挂盒 ${robot.hardwareBoxId}`,
    imageSrc: stageImgSrc,
    imageAlt: `${robot.name} ${skill?.name || ''}`,
    toolLabel,
    skillLabel: skill ? `${skill.indexLabel} ${skill.name}` : '',
    alertText: canFlash ? '' : `预检未通过 · 禁止刷入（${blockers.length} 项阻断）`,
    topRightHtml: `
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn sm warn" data-action="apply-u03-block">演示 U03 双阻断</button>
      </div>`
  });

  return `
    <div class="tri-grid">
      <aside class="panel col-panel">
        <div class="col-head">
          <h2>选择目标设备</h2>
          <span class="sub">共 ${robots.length} 台</span>
        </div>
        <div class="robot-list">${listHtml}</div>
      </aside>

      ${stageHtml}

      <aside class="panel col-panel">
        <div class="col-head">
          <h2>${esc(robot.name)}</h2>
          <button type="button" class="btn ghost sm" data-action="toggle-all-skills">
            ${showAllSkills ? '仅看本机支持' : '查看全部 5 项技能（测能力拦截）'}
          </button>
        </div>

        <div class="skill-grid">${skillButtonsHtml}</div>

        <div>
          <p class="section-label">技能参数配置（抱箱限速安全上限 0.40 m/s）</p>
          <div class="param-list">${fieldsHtml}</div>
        </div>

        <div class="preflight-box ${canFlash ? 'is-pass' : 'is-block'}">
          <div class="preflight-title">
            <span>${canFlash ? '✓ 预检通过 · 允许刷入 SkillBox' : `✕ 预检拦截（${blockers.length} 项未满足）`}</span>
            <span class="pill ${canFlash ? 'is-ok' : 'is-danger'}">${canFlash ? '可刷入' : '已阻断'}</span>
          </div>
          ${checksHtml}
        </div>

        <div style="margin-top:auto;">
          <button type="button" class="btn primary full" data-action="confirm-flash" ${canFlash ? '' : 'disabled'}>
            ${canFlash ? `确认并刷入 SkillBox（${esc(robot.hardwareBoxId)}）` : '预检未通过，暂不可刷入'}
          </button>
        </div>
      </aside>
    </div>`;
}
