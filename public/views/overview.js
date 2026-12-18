// Overview (SPECS 8): Last mile, repositories and proof from the derived
// state (8.1), project suggestions (6.9) and the commit heatmap (8.6).
// Next steps, the timeline and the calendar are in views/plan.js.

import { $, el, plural, toast } from '../dom.js';
import { P, change, editingDisabled } from '../projects.js';
import { openNewProject } from './project-forms.js';
import { renderHeatmap } from '../components/heatmap.js';
import { cc } from '../cc.js';
import { renderLastMileList, hueFor, initial } from '../components/lastmile.js';
import { proofCard, repoPill } from './shipping.js';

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
  // A repo git couldn't read still counts in "across N repos" but adds nothing; say so.
  const failed = stats.failed || 0;
  const sub = $('#heat-sub');
  sub.textContent =
    `Commits per day across ${stats.repos} ${plural(stats.repos, 'repo')}` +
    (mode === 'public' ? ', public repos only' : '') +
    (emails.length ? `, by ${emails.join(', ')}` : ', every author') +
    (failed ? `; ${failed} couldn't be read.` : '.');
  if (failed) sub.title = (stats.failedPaths || []).join('\n');
  else sub.removeAttribute('title');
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

/* ── From the derived state (SPECS 8.1) ─────────────────────────────────── */

const REPOS_SHOWN = 7;

function repoRow(repo) {
  const li = el('li', `repo-row ${hueFor(repo.name)}`);
  const badge = el('span', 'repo-badge', initial(repo.name));
  badge.setAttribute('aria-hidden', 'true');
  const body = el('div', 'repo-body');
  body.append(el('div', 'repo-name', repo.name), repoPill(repo));
  li.append(badge, body, el('span', 'repo-days', repo.days == null ? '—' : `${repo.days} d`));
  li.title = repo.days == null ? repo.name : `${repo.name}: last commit ${repo.days} ${plural(repo.days, 'day')} ago`;
  return li;
}

export function renderOverviewState(state) {
  const items = state.lastMile;
  $('#ov-lastmile-panel').hidden = false;
  $('#ov-lastmile-tag').textContent = items.length ? `${items.length} stalled` : '';
  renderLastMileList($('#ov-lastmile'), items, state.generatedAt);

  // Most recently touched first: what you are working on now.
  // Quiet repos stay out of Overview; they're listed only under Shipping > All repos.
  const repos = state.repos.filter((r) => r.status !== 'quiet').sort((a, b) => (a.days ?? 1e9) - (b.days ?? 1e9));
  $('#ov-repos-panel').hidden = !repos.length;
  $('#ov-repos-count').textContent = String(repos.length);
  $('#ov-repos').replaceChildren(...repos.slice(0, REPOS_SHOWN).map(repoRow));
  $('#ov-repos-all').textContent = `All ${repos.length} repositories`;
  $('#ov-repos-all').hidden = repos.length <= REPOS_SHOWN;

  const proof = $('#ov-proof');
  proof.hidden = false;
  proof.replaceChildren(...proofCard(state.proof));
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
