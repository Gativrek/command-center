// Overview (SPECS 8). Phase 1: the commit heatmap. Next steps, the timeline
// and the calendar come with projects (ROADMAP Phases 2–5).

import { $, el, plural } from '../dom.js';
import { renderHeatmap } from '../components/heatmap.js';

let mode = localStorage.getItem('heatMode') === 'public' ? 'public' : 'all';
let last = null;

function draw() {
  for (const b of document.querySelectorAll('[data-heat-mode]')) {
    b.setAttribute('aria-pressed', String(b.dataset.heatMode === mode));
  }
  if (!last) return;
  const host = $('#heatmap');
  if (last.error) {
    host.replaceChildren(el('p', 'sub', `Couldn't read commit history: ${last.error}`));
    return;
  }
  const { heatmap, stats, emails } = last.value;
  $('#heat-sub').textContent =
    `Commits per day across ${stats.repos} ${plural(stats.repos, 'repo')}` +
    (mode === 'public' ? ', public repos only' : '') +
    (emails.length ? `, by ${emails.join(', ')}.` : ', every author.');
  renderHeatmap(host, heatmap, mode);
}

export function initOverview() {
  for (const b of document.querySelectorAll('[data-heat-mode]')) {
    b.addEventListener('click', () => {
      mode = b.dataset.heatMode;
      localStorage.setItem('heatMode', mode);
      draw();
    });
  }
  draw();
}

/** result: { value: { heatmap, stats, emails } } or { error: message }. */
export function renderOverview(result) {
  last = result;
  draw();
}
