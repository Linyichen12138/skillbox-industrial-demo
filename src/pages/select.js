import { BODY_MODELS, QUICK_PRESETS, SKILLS } from '../data/catalog.js';
import { selectAllRobots, selectRobotSummary } from '../app/selectors.js';
import { renderRobotStageHtml } from '../ui/robot-stage.js';
import { esc, toneClass } from '../ui/escape.js';

export function renderSelectPage(state, uiState) {
  const robots = selectAllRobots(state);
  const current = selectRobotSummary(state, state.selectedRobotId) || robots[0];
  const model = BODY_MODELS[current.modelId];
  const allowedSkills = model.allowedSkills.map((id) => SKILLS[id]);
  const presets = QUICK_PRESETS[current.id] || QUICK_PRESETS[current.modelId] || [];

  const listHtml = robots
    .map((item) => {
      const isSelected = item.id === current.id;
      const zoneName = item.zone?.name || '工厂区域';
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
              <span>${esc(zoneName)}</span>
            </div>
            <div><span class="pill ${toneClass(item.tone)}">${esc(item.statusShort)}</span></div>
          </div>
        </button>`;
    })
    .join('');

  const skillCardsHtml = allowedSkills
    .map((sk) => {
      const isActive = current.draft?.skillId === sk.id;
      return `
        <button type="button" class="skill-chip ${isActive ? 'is-active' : ''}"
          data-action="select-skill" data-skill-id="${esc(sk.id)}">
          <span class="skill-chip-title">
            <span>${esc(sk.indexLabel)} ${esc(sk.name)}</span>
            ${isActive ? '<span class="pill is-accent">已选</span>' : ''}
          </span>
          <span class="skill-chip-desc">${esc(sk.shortDesc)}</span>
        </button>`;
    })
    .join('');

  const presetHtml = presets
    .map((p) => `
      <button type="button" class="preset-btn" data-action="apply-preset" data-preset-id="${esc(p.id)}">
        ${esc(p.label)}
      </button>`)
    .join('');

  const stageHtml = renderRobotStageHtml({
    title: current.name,
    subtitle: `${model.mobilityLabel} · 铭牌 ${current.bodySn} · 外挂盒 ${current.hardwareBoxId}`,
    imageSrc: model.idleImage,
    imageAlt: `${current.name} 待命外观`,
    toolLabel: model.toolLabel,
    skillLabel: current.skill ? `${current.skill.indexLabel} ${current.skill.name}` : '',
    topRightHtml: `<span class="pill ${toneClass(current.tone)}"><i class="dot ${toneClass(current.tone)}"></i>${esc(current.statusShort)}</span>`
  });

  const powerSummary = model.mobility === 'fixed'
    ? (current.online ? '固定工位市电 · 在线就绪' : '固定工位市电 · 离线')
    : `最低单包电量 ${current.power.minPct ?? '--'}%${current.charging ? '（充电中）' : ''}`;

  return `
    <div class="tri-grid">
      <aside class="panel col-panel">
        <div class="col-head">
          <h2>选择机器人本体</h2>
          <span class="sub">共 ${robots.length} 台设备</span>
        </div>
        <div class="robot-list">${listHtml}</div>
      </aside>

      ${stageHtml}

      <aside class="panel col-panel">
        <div class="col-head">
          <h2>${esc(current.name)}</h2>
          <span class="pill">${esc(model.mobilityLabel)}</span>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--text-secondary);">
          <span class="pill ${current.power.ok ? 'is-ok' : 'is-danger'}">${esc(powerSummary)}</span>
          <span class="pill mono">${esc(current.hardwareBoxId)}</span>
        </div>

        <div>
          <p class="section-label">本机可用业务技能（${allowedSkills.length}）</p>
          <div class="skill-grid">${skillCardsHtml}</div>
        </div>

        <div>
          <p class="section-label">自然语言任务指令（仅填充草稿，不直接发车）</p>
          <textarea class="prompt-box" data-role="natural-input"
            placeholder="例如：把成品箱送到 1 号放箱台，返程带空箱">${esc(uiState.commandText || '')}</textarea>
          <div style="display:flex;justify-content:flex-end;margin-top:8px;">
            <button type="button" class="btn sm" data-action="apply-natural-cmd">解析到草稿</button>
          </div>
        </div>

        <div>
          <p class="section-label">常用快捷指令</p>
          <div class="preset-row">${presetHtml}</div>
        </div>

        <div style="margin-top:auto;display:flex;flex-direction:column;gap:8px;">
          <button type="button" class="btn primary full" data-action="go-configure">
            进入技能配置与预检 →
          </button>
          <button type="button" class="btn ghost full" data-action="jump-monitor-current">
            直接查看 04 全厂统一监管
          </button>
        </div>
      </aside>
    </div>`;
}
