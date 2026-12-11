import { esc } from './escape.js';

export function renderRobotStageHtml({
  title,
  subtitle,
  imageSrc,
  imageAlt,
  toolLabel,
  skillLabel = '',
  alertText = '',
  topRightHtml = ''
}) {
  return `
    <section class="stage-panel">
      <div class="stage-top">
        <div class="stage-heading">
          <h1>${esc(title)}</h1>
          <p>${esc(subtitle)}</p>
        </div>
        ${topRightHtml}
      </div>
      ${alertText ? `<div class="stage-alert-banner" role="alert">⚠ ${esc(alertText)}</div>` : ''}
      <div class="stage-visual">
        <img class="stage-img" src="${esc(imageSrc)}" alt="${esc(imageAlt)}" data-stage-img="1" />
      </div>
      <div class="stage-footer">
        ${skillLabel ? `<span class="pill is-accent">当前技能 · ${esc(skillLabel)}</span>` : ''}
        <span class="tool-caption">末端工装：${esc(toolLabel)}</span>
      </div>
    </section>`;
}
