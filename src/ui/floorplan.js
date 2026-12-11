import { esc } from './escape.js';

function statusStroke(tone) {
  if (tone === 'danger') return '#FF6B6B';
  if (tone === 'warn') return '#F5B963';
  if (tone === 'accent') return '#B69CFF';
  return '#3CD88A';
}

export function renderFloorplanHtml(floorplan, { pinAction = 'select-monitor-robot', compact = false } = {}) {
  const { mapImage, viewBox, zones, routes, pins, selectedRobotId } = floorplan;
  const vbW = viewBox?.width || 1000;
  const vbH = viewBox?.height || 750;

  const zoneLabelsSvg = (zones || [])
    .filter((z) => z.id !== 'corridor')
    .map((z) => {
      const lx = z.labelPos?.x ?? (z.box.x + z.box.w / 2);
      const ly = z.labelPos?.y ?? (z.box.y + 30);
      const pillW = Math.max(122, z.name.length * 16 + 26);
      const rx = lx - pillW / 2;
      const ry = ly - 15;
      return `
        <g class="map-zone-label">
          <rect x="${rx}" y="${ry}" width="${pillW}" height="30" rx="10"
            fill="rgba(22, 24, 34, 0.86)" stroke="rgba(182, 156, 255, 0.48)" stroke-width="1.4" />
          <text x="${lx}" y="${ly + 5}" text-anchor="middle" fill="#F3F4F8"
            font-size="14" font-weight="600" font-family="-apple-system, PingFang SC, sans-serif">${esc(z.name)}</text>
        </g>`;
    })
    .join('');

  const routesSvg = (routes || [])
    .map((rt) => {
      if (!rt.waypoints || rt.waypoints.length < 2) return '';
      const pts = rt.waypoints.map((p) => `${p.x},${p.y}`).join(' ');
      const stroke = rt.active ? '#B69CFF' : 'rgba(182, 156, 255, 0.36)';
      const width = rt.active ? 4.5 : 2.5;
      return `
        <polyline points="${pts}" fill="none" stroke="${stroke}"
          stroke-width="${width}" stroke-dasharray="10 7" stroke-linecap="round" stroke-linejoin="round" />`;
    })
    .join('');

  // Spread overlapping robot pins that share the same/nearby coordinates so every pin stays independently clickable
  const placedPins = [];
  const rawPins = (pins || []).map((pin) => ({ ...pin, renderPos: { ...pin.pos } }));
  const groups = new Map();
  for (const pin of rawPins) {
    const key = `${Math.round(pin.pos.x / 24)}:${Math.round(pin.pos.y / 24)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(pin);
  }
  for (const group of groups.values()) {
    if (group.length > 1) {
      const step = 76;
      const startOffset = -((group.length - 1) * step) / 2;
      group.forEach((pin, idx) => {
        pin.renderPos = {
          x: Math.max(46, Math.min(vbW - 46, pin.pos.x + startOffset + idx * step)),
          y: pin.pos.y
        };
      });
    }
    placedPins.push(...group);
  }

  const pinsSvg = placedPins
    .map((pin) => {
      const isSelected = pin.robotId === selectedRobotId;
      const color = isSelected ? '#B69CFF' : statusStroke(pin.tone);
      const tagText = isSelected ? `${pin.shortLabel} · ${pin.statusShort}` : pin.shortLabel;
      const tagW = Math.max(66, tagText.length * 12.5 + 22);
      const cx = pin.renderPos.x;
      const cy = pin.renderPos.y;
      const tagX = Math.max(12, Math.min(vbW - tagW - 12, cx - tagW / 2));
      const tagY = cy > 90 ? cy - 46 : cy + 18;
      const leader = (cx !== pin.pos.x || cy !== pin.pos.y)
        ? `<line x1="${pin.pos.x}" y1="${pin.pos.y}" x2="${cx}" y2="${cy}" stroke="rgba(255,255,255,0.45)" stroke-width="1.5" stroke-dasharray="3 3" />`
        : '';
      return `
        <g class="map-pin-group" role="button" tabindex="0"
          data-action="${esc(pinAction)}" data-robot-id="${esc(pin.robotId)}"
          aria-label="${esc(pin.name)} ${esc(pin.statusShort)}">
          ${leader}
          ${isSelected ? `<circle cx="${cx}" cy="${cy}" r="26" fill="rgba(182, 156, 255, 0.24)" />` : ''}
          <circle cx="${cx}" cy="${cy}" r="${isSelected ? 13 : 10}"
            fill="${color}" stroke="#FFFFFF" stroke-width="3" />
          <rect x="${tagX}" y="${tagY}" width="${tagW}" height="26" rx="8"
            fill="${isSelected ? '#8B6BFF' : 'rgba(15, 18, 26, 0.9)'}"
            stroke="${isSelected ? '#E5DCFF' : color}" stroke-width="1.4" />
          <text x="${tagX + tagW / 2}" y="${tagY + 17.5}" text-anchor="middle"
            fill="#FFFFFF" font-size="12.5" font-weight="650"
            font-family="-apple-system, PingFang SC, sans-serif">${esc(tagText)}</text>
        </g>`;
    })
    .join('');

  return `
    <div class="map-shell">
      <img class="map-bg" src="${esc(mapImage)}" alt="智能手机无人工厂六空间俯视平面图" />
      <svg class="map-svg" viewBox="0 0 ${vbW} ${vbH}" preserveAspectRatio="xMidYMid meet">
        ${routesSvg}
        ${zoneLabelsSvg}
        ${pinsSvg}
      </svg>
    </div>
    ${compact ? '' : `
      <div class="map-legend">
        <span><i class="dot is-accent" style="display:inline-block;margin-right:5px;"></i>当前选中设备</span>
        <span><i class="dot is-ok" style="display:inline-block;margin-right:5px;"></i>运行 / 待命</span>
        <span><i class="dot is-warn" style="display:inline-block;margin-right:5px;"></i>现场等待自恢复</span>
        <span><i class="dot is-danger" style="display:inline-block;margin-right:5px;"></i>需维护介入</span>
      </div>`}`;
}
