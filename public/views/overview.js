// Overview (SPECS 8). So far: project suggestions (6.9) and the commit
// heatmap. Next steps, the timeline and the calendar come in ROADMAP Phase 5.

import { $, el, plural, toast } from '../dom.js';
import { P, change, editingDisabled } from '../projects.js';
import { openNewProject } from './project-forms.js';
import { renderHeatmap } from '../components/heatmap.js';
import { cc } from '../cc.js';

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

/* ── Suggestions (SPECS 6.9) ──────────────────────────────────────────────── */

const SHOWN = 5;

export function renderSuggestions() {
  const panel = $('#suggestions');
  const items = editingDisabled() ? [] : P.suggestions;
  panel.hidden = !items.length;
  if (!items.length) return;
  const n = items.length;
  $('#suggest-title').textContent = `${n} ${plural(n, 'folder')} ${n === 1 ? 'has' : 'have'} a roadmap but no project`;

  const list = $('#suggest-list');
  list.replaceChildren();
  for (const s of items.slice(0, SHOWN)) {
    const row = el('div', 'suggest-row');
    const label = el('div', 'suggest-name');
    label.append(el('b', null, s.name), el('code', null, s.folder), el('span', 'muted', s.file));
    const actions = el('div', 'ask-actions');
    const add = el('button', 'ghost', 'Add');
    const ignore = el('button', 'ghost', 'Ignore');
    add.type = ignore.type = 'button';
    add.title = 'Create a project for this folder';
    ignore.title = "Don't suggest this folder again";
    add.addEventListener('click', () => openNewProject({ name: s.name, folder: s.folder }));
    ignore.addEventListener('click', async () => {
      ignore.disabled = add.disabled = true;
      try {
        await change(() => cc.projects.ignore({ baseVersion: P.version, folder: s.folder }));
        toast(`${s.name} won't be suggested again.`);
      } catch (err) {
        toast(err.message);
        ignore.disabled = add.disabled = false;
      }
    });
    actions.append(add, ignore);
    row.append(label, actions);
    list.append(row);
  }
  if (n > SHOWN) list.append(el('p', 'muted', `and ${n - SHOWN} more after these.`));
}
