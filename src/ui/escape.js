export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function toneClass(tone) {
  if (tone === 'ok' || tone === 'pass') return 'is-ok';
  if (tone === 'warn') return 'is-warn';
  if (tone === 'danger' || tone === 'block') return 'is-danger';
  return 'is-accent';
}
