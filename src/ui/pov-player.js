import { esc } from './escape.js';

export function renderPovPlayerHtml(media, { robotName, roleView, onExceptionAction = '' } = {}) {
  const showVideo = Boolean(media.videoSrc && !media.isException && !media.isFinalHold);
  const hudMode = media.isException
    ? '现场异常演练画面'
    : showVideo
      ? '第一视角实时回传 · MP4'
      : media.isFinalHold
        ? '放箱落桌定格核对（P04）'
        : '第一视角实时回传 · 静态首帧';

  const isSquareFallback = typeof media.imageSrc === 'string' && media.imageSrc.startsWith('assets/robots/');
  const mediaEl = showVideo
    ? `<video class="pov-media" data-pov-video="1"
         data-run-key="${esc(media.playbackKey || '')}"
         src="${esc(media.videoSrc)}?v=111"
         poster="${esc(media.imageSrc)}"
         autoplay muted playsinline></video>`
    : `<img class="pov-media" ${isSquareFallback ? 'style="object-fit:contain;"' : ''} src="${esc(media.imageSrc)}" alt="${esc(robotName)} 第一视角画面" />`;

  const overlayHtml = media.alertBanner
    ? `<div class="pov-alert-overlay ${media.alertTone === 'danger' ? 'is-danger' : ''}">
         <div>
           <div style="font-size:13px;font-weight:700;color:${media.alertTone === 'danger' ? '#FF8E8E' : '#F9D294'};">
             ${esc(media.alertCode ? `${media.alertCode} · ` : '')}${esc(media.alertTitle)}
           </div>
           <div style="font-size:12px;color:#E7E9F0;margin-top:2px;">${esc(media.alertBanner)}</div>
         </div>
         ${onExceptionAction ? `
           <button type="button" class="btn sm ${media.alertTone === 'danger' ? 'danger' : 'ok'}"
             data-action="${esc(onExceptionAction)}">${esc(media.clearLabel || '确认已解除')}</button>` : ''}
       </div>`
    : '';

  return `
    <div class="pov-stage">
      ${mediaEl}
      <div class="pov-hud-top">
        <span class="pov-badge">
          <i class="dot ${media.isException ? 'is-warn' : 'is-ok'}"></i>
          ${esc(media.cameraLabel || '机载第一视角')}
        </span>
        <span class="pov-badge">${esc(hudMode)} · ${roleView === 'maint' ? '维护视角' : '工人视角'}</span>
      </div>
      ${overlayHtml}
    </div>`;
}
