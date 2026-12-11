import { BODY_MODELS, SKILLS } from '../data/catalog.js';
import { ZONES } from '../data/factory.js';
import { selectAllRobots, selectFloorplanData, selectRobotSummary } from '../app/selectors.js';
import { renderFloorplanHtml } from '../ui/floorplan.js';
import { esc, toneClass } from '../ui/escape.js';

function renderBatteryBars(robot, model) {
  if (model.mobility === 'fixed') {
    return `
      <div class="check-row is-pass">
        <span>⚡ 固定工位工业市电 · ${robot.online ? '在线就绪' : '离线'}</span>
      </div>`;
  }
  const labels = { main: '主电', left: '左副', right: '右副', aux: '副电' };
  const rows = Object.entries(robot.batteryPacks || {})
    .map(([key, pack]) => {
      const cls = pack.pct < 20 ? 'is-danger' : pack.pct < 40 ? 'is-warn' : 'is-ok';
      return `
        <div class="battery-row">
          <span style="color:var(--text-secondary);">${esc(labels[key] || key)}</span>
          <div class="progress-track"><div class="progress-fill ${cls}" style="width:${Math.max(0, Math.min(100, pack.pct))}%;"></div></div>
          <span class="mono" style="text-align:right;color:${pack.pct < 20 ? 'var(--danger)' : 'var(--text-primary)'};">${pack.pct}%</span>
        </div>`;
    })
    .join('');
  return `<div class="battery-rows">${rows}</div>`;
}

export function renderDevicesPage(state) {
  const robots = selectAllRobots(state);
  const viewMode = state.devicesView === 'cards' ? 'cards' : 'map';
  const focused = selectRobotSummary(state, state.selectedRobotId) || robots[0];
  const floorplan = selectFloorplanData(state);

  const toolbarHtml = `
    <div class="devices-toolbar">
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
        <div class="seg" role="tablist" aria-label="设备视图切换">
          <button type="button" class="seg-btn ${viewMode === 'map' ? 'is-active' : ''}" data-action="set-devices-view" data-devices-view="map">全景地图</button>
          <button type="button" class="seg-btn ${viewMode === 'cards' ? 'is-active' : ''}" data-action="set-devices-view" data-devices-view="cards">硬件卡片（${robots.length}）</button>
        </div>
        <span style="font-size:12.5px;color:var(--text-muted);">地图与工位标定版本 <span class="mono">${esc(floorplan.mapVersion)}</span></span>
      </div>
      <button type="button" class="btn primary" data-action="open-bind-modal">+ 接入新 SkillBox</button>
    </div>`;

  if (viewMode === 'cards') {
    const cardsHtml = robots
      .map((item) => {
        const model = BODY_MODELS[item.modelId];
        const zoneName = item.zone?.name || ZONES.find((z) => z.id === item.zoneId)?.name || '工厂区域';
        const pText = model.mobility === 'fixed'
          ? '市电已接入（就绪）'
          : `最低电芯 ${item.power.minPct ?? '--'}%${item.charging ? ' · 充电中' : ''}`;
        return `
          <article class="panel hw-card">
            <img class="hw-thumb" src="${esc(model.idleImage)}" alt="${esc(item.name)}" />
            <div style="min-width:0;display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <strong style="font-size:16px;">${esc(item.name)}</strong>
                <div style="display:flex;gap:6px;">
                  <span class="pill">${esc(model.mobilityLabel)}</span>
                  <span class="pill ${toneClass(item.tone)}">${esc(item.statusShort)}</span>
                </div>
              </div>
              <div style="font-size:12.5px;color:var(--text-secondary);">
                所属车间：${esc(zoneName)}
              </div>
              <div class="mono" style="font-size:12px;color:var(--text-muted);">
                铭牌 ${esc(item.bodySn)} ｜ 绑定盒 ${esc(item.hardwareBoxId)}
              </div>
              <div style="font-size:12px;color:${item.power.ok ? 'var(--ok)' : 'var(--danger)'};">
                供电状态：${esc(pText)}
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:4px;">
                <button type="button" class="btn sm" data-action="device-go-config" data-robot-id="${esc(item.id)}">配置技能</button>
                <button type="button" class="btn sm primary" data-action="device-go-monitor" data-robot-id="${esc(item.id)}">实时监控</button>
              </div>
            </div>
          </article>`;
      })
      .join('');
    return `${toolbarHtml}<div class="devices-card-grid">${cardsHtml}</div>`;
  }

  // Map + Hardware Archive Detail (U06)
  const model = BODY_MODELS[focused.modelId];
  const coveredNames = (model.coveredZoneIds || []).map((id) => ZONES.find((z) => z.id === id)?.name).filter(Boolean);
  const skillTags = (model.allowedSkills || []).map((id) => `${SKILLS[id].indexLabel} ${SKILLS[id].name}`);

  return `
    ${toolbarHtml}
    <div class="devices-map-grid">
      <section class="panel col-panel">
        <div class="col-head">
          <h2>全厂空间与设备分布</h2>
          <span class="sub">点击点位查看右侧硬件档案</span>
        </div>
        ${renderFloorplanHtml(floorplan, { pinAction: 'select-robot' })}
      </section>

      <aside class="panel col-panel">
        <div style="display:flex;align-items:center;gap:14px;">
          <img class="robot-avatar" style="width:74px;height:74px;" src="${esc(model.avatarImage)}" alt="${esc(focused.name)}" />
          <div style="min-width:0;flex:1;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <h2 style="margin:0;font-size:18px;">${esc(focused.name)}</h2>
              <span class="pill ${toneClass(focused.tone)}">${esc(focused.statusShort)}</span>
              <span class="pill">${esc(model.mobilityLabel)}</span>
            </div>
            <div class="mono" style="font-size:12px;color:var(--text-secondary);margin-top:6px;">
              铭牌 ${esc(focused.bodySn)} · 外挂盒 ${esc(focused.hardwareBoxId)}
            </div>
          </div>
        </div>

        <div>
          <p class="section-label">供电与多电池组实时状态</p>
          ${renderBatteryBars(focused, model)}
        </div>

        <div class="param-list">
          <div class="param-row">
            <span class="param-label">地图与工位标定</span>
            <span class="pill is-ok mono">✓ 已校验 · ${esc(floorplan.mapVersion)}</span>
          </div>
          <div class="param-row">
            <span class="param-label">末端工装结构</span>
            <span style="font-size:12.5px;">${esc(model.toolLabel)}</span>
          </div>
        </div>

        <div>
          <p class="section-label">覆盖车间空间</p>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${coveredNames.map((n) => `<span class="pill">${esc(n)}</span>`).join('')}
          </div>
        </div>

        <div>
          <p class="section-label">本机开放技能（${skillTags.length}）</p>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${skillTags.map((t) => `<span class="pill is-accent">${esc(t)}</span>`).join('')}
          </div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:auto;">
          <button type="button" class="btn primary" data-action="device-go-config" data-robot-id="${esc(focused.id)}">去配置技能</button>
          <button type="button" class="btn" data-action="device-go-monitor" data-robot-id="${esc(focused.id)}">查看第一视角</button>
        </div>
      </aside>
    </div>`;
}
