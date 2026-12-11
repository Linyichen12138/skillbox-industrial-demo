import { esc } from './escape.js';

export function renderBindDialogHtml({ open, form, preview, zones }) {
  if (!open) return '';

  const zoneOptions = (zones || [])
    .filter((z) => z.id !== 'corridor')
    .map((z) => `<option value="${esc(z.id)}" ${form.zoneId === z.id ? 'selected' : ''}>${esc(z.name)}</option>`)
    .join('');

  let previewHtml = '';
  if (preview) {
    if (preview.status === 'ok' || preview.status === 'existing') {
      previewHtml = `
        <div class="recog-card">
          ${preview.model?.idleImage ? `<img class="recog-thumb" src="${esc(preview.model.idleImage)}" alt="${esc(preview.model.name)}" />` : ''}
          <div style="min-width:0;flex:1;">
            <div style="font-size:13.5px;font-weight:700;color:#3CD88A;">
              ✓ ${preview.status === 'existing' ? '已登记设备（幂等回显）' : '铭牌识别成功'}
            </div>
            <div style="font-size:13px;font-weight:600;margin-top:3px;">${esc(preview.model?.name || '')}</div>
            <div style="font-size:12px;color:#A6ADBE;margin-top:2px;">${esc(preview.message)}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:7px;">
              ${(preview.unlockedSkills || []).map((s) => `<span class="pill is-ok">${esc(s)}</span>`).join('')}
            </div>
          </div>
        </div>`;
    } else if (preview.status === 'unrecognized') {
      previewHtml = `
        <div class="recog-card is-warn">
          <div style="min-width:0;flex:1;">
            <div style="font-size:13.5px;font-weight:700;color:#F5B963;">⚠ 未识别设备铭牌（不开放技能）</div>
            <div style="font-size:12px;color:#E7E9F0;margin-top:4px;">${esc(preview.message)}</div>
          </div>
        </div>`;
    } else {
      previewHtml = `
        <div class="recog-card is-danger">
          <div style="min-width:0;flex:1;">
            <div style="font-size:13.5px;font-weight:700;color:#FF8E8E;">✕ 校验未通过</div>
            <div style="font-size:12px;color:#FAD0D0;margin-top:4px;">${esc(preview.message)}</div>
          </div>
        </div>`;
    }
  }

  const canSubmit = preview && (preview.status === 'ok' || preview.status === 'existing');

  return `
    <div class="modal-backdrop" data-action="close-bind-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="bind-modal-title">
        <div class="modal-head">
          <h3 id="bind-modal-title">接入新设备与 SkillBox 绑定</h3>
          <button type="button" class="btn ghost sm" data-action="close-bind-modal" aria-label="关闭弹窗">✕</button>
        </div>

        <div class="preset-row">
          <button type="button" class="preset-btn" data-action="fill-bind-example" data-example="valid">示例：IND-SORT-05（可识别新机）</button>
          <button type="button" class="preset-btn" data-action="fill-bind-example" data-example="unknown">示例：UNKNOWN-999（未知铭牌）</button>
          <button type="button" class="preset-btn" data-action="fill-bind-example" data-example="conflict">示例：编号冲突测试</button>
        </div>

        <div class="param-list">
          <label class="param-row">
            <span class="param-label">设备铭牌号</span>
            <span class="param-control">
              <input class="field-input mono" data-bind-field="bodySn" value="${esc(form.bodySn)}" placeholder="如 IND-SORT-05" />
            </span>
          </label>
          <label class="param-row">
            <span class="param-label">外挂盒编号</span>
            <span class="param-control">
              <input class="field-input mono" data-bind-field="hardwareBoxId" value="${esc(form.hardwareBoxId)}" placeholder="如 SB-IND-005" />
            </span>
          </label>
          <label class="param-row">
            <span class="param-label">部署车间</span>
            <span class="param-control">
              <select class="field-select" data-bind-field="zoneId">${zoneOptions}</select>
            </span>
          </label>
        </div>

        ${previewHtml}

        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:4px;">
          <button type="button" class="btn" data-action="close-bind-modal">取消</button>
          <button type="button" class="btn primary" data-action="submit-bind-modal" ${canSubmit ? '' : 'disabled'}>
            确认绑定并上线
          </button>
        </div>
      </div>
    </div>`;
}
