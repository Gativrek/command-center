// Shipping (SPECS 5): Last mile, the shipped shelf, proof of work, the
// ladder, research and watched roots. A decision or undo asks the shell to
// refresh (onWrite).

import { $, el, plural, toast } from '../dom.js';
import { cc } from '../cc.js';
import { renderLastMileList } from '../components/lastmile.js';
import { renderShelf } from '../components/shelf.js';

let onWrite = async () => {};

/* ── Render ───────────────────────────────────────────────────────────────── */

/** "2 papers + 3 accepted"-style cell for the proof grid. */
function cell(label, value, extra) {
  const c = el('div', 'proof-cell');
  const v = el('div', 'proof-cell-value', value);
  if (extra) v.append(' ', el('span', 'muted', extra));
  c.append(el('div', 'proof-cell-label', label), v);
  return c;
}

/**
 * The compact proof card used on Overview: published repos as the loudest
 * number, then papers, writing and NDA work (SPECS 8.1).
 */
export function proofCard(proof) {
  const hero = el('div', 'proof-hero');
  hero.append(el('b', null, String(proof.liveRepos)), el('span', null, proof.liveRepos === 1 ? 'published repo' : 'published repos'));
  const grid = el('div', 'proof-cells');
  const accepted = proof.writingAccepted?.length || 0;
  grid.append(
    cell('Papers', String(proof.writingPublished), accepted ? `+ ${accepted} accepted` : null),
    cell('In writing', proof.writingInProgress.length ? proof.writingInProgress.map((w) => w.split(':')[0]).join(', ') : 'None'),
    cell('Under NDA', proof.hiddenByNda.length ? `${proof.hiddenByNda.length} ${proof.hiddenByNda.length === 1 ? 'body' : 'bodies'} of work` : 'None'),
  );
  return [hero, grid];
}

function metric(value, label) {
  const node = el('div', value ? 'metric' : 'metric is-zero');
  node.append(el('b', null, String(value)), el('span', null, label));
  return node;
}

function listing(title, items) {
  const box = el('div', 'listing');
  box.append(el('h4', null, title));
  const ul = el('ul');
  for (const w of items) ul.append(el('li', null, w));
  box.append(ul);
  return box;
}

function renderProof(proof) {
  const host = $('#proof');
  host.replaceChildren();

  const metrics = el('div', 'metrics');
  const accepted = proof.writingAccepted?.length || 0;
  metrics.append(
    // "Published", not "public": offline we can see a remote exists, not that
    // the remote is public.
    metric(proof.liveRepos, 'published repos'),
    metric(proof.writingPublished, 'papers published'),
    metric(accepted, 'accepted, not yet published'),
  );
  host.append(metrics);

  const hidden = proof.commitsThisMonth - proof.publicCommitsThisMonth;
  if (proof.commitsThisMonth > 0) {
    host.append(el('p', 'sub', hidden > 0
      ? `${proof.commitsThisMonth} commits this month, ${hidden} of them in private repos.`
      : `${proof.commitsThisMonth} commits this month, all in published repos.`));
  }
  if (accepted) host.append(listing('Accepted, awaiting publication', proof.writingAccepted));
  if (proof.writingInProgress.length) host.append(listing('In writing', proof.writingInProgress));
  if (proof.hiddenByNda.length) {
    const nda = el('div', 'nda');
    nda.append(el('span', 'pill pill-hold', 'Under NDA'), el('span', null, `${proof.hiddenByNda.join(', ')}.`));
    host.append(nda);
  }
}

const RUNG = {
  done: ['Done', 'is-done'],
  current: ['Here', 'is-here'],
  next: ['Next', 'is-next'],
  future: ['Later', 'is-later'],
};

/** The ladder as a staircase: each rung a step higher than the last (SPECS 5.4). */
function renderLadder(rungs) {
  const host = $('#ladder');
  host.replaceChildren();
  host.style.gridTemplateColumns = `repeat(${Math.max(1, rungs.length)}, minmax(0, 1fr))`;
  rungs.forEach((rung, i) => {
    const [label, cls] = RUNG[rung.state] || RUNG.future;
    const li = el('li', `rung ${cls}`);
    li.style.minHeight = `${84 + i * 28}px`;
    if (rung.state === 'current') {
      const dot = el('span', 'rung-dot');
      dot.setAttribute('aria-hidden', 'true');
      li.append(dot);
    }
    const state = el('div', 'rung-state');
    if (rung.state === 'done') {
      state.innerHTML = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 5.2l2.3 2.3L8.5 2.6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
    }
    state.append(label);
    li.append(state, el('div', 'rung-name', rung.rung));
    if (rung.detail) li.append(el('div', 'rung-detail', rung.detail));
    host.append(li);
  });
}

const RESEARCH_PILL = {
  active: ['pill pill-accent', 'Active'],
  complete: ['pill pill-hold', 'Done, unpublished'],
  published: ['pill pill-ok', 'Published'],
  paused: ['pill pill-quiet', 'Paused'],
};

function renderResearch(items) {
  $('#research-panel').hidden = !items.length;
  const host = $('#research');
  host.replaceChildren();
  for (const item of items) {
    const row = el('div', 'res');
    const head = el('div', 'res-head');
    const [cls, label] = RESEARCH_PILL[item.state] || ['pill pill-mute', item.state];
    head.append(el('b', null, item.title), el('span', cls, label));
    row.append(head);
    if (item.detail) row.append(el('p', 'res-detail', item.detail));
    host.append(row);
  }
}

const WATCH_PILL = {
  unversioned: ['pill pill-nogit', 'Not in git'],
  'local-git': ['pill pill-local', 'Local git only'],
  published: ['pill pill-ok', 'Published'],
};

/**
 * Watched roots are reported, never judged: no counters, no stall colouring.
 * The summary table first; every folder behind a disclosure.
 */
function renderWatched(items, summary) {
  const section = $('#watch-section');
  section.hidden = !items.length;
  if (!items.length) return;

  $('#watch-sub').textContent = 'Reported, never judged. Promote one into config.json to track it.';
  $('#watch-table tbody').replaceChildren(...summary.filter((r) => r.total).map((r) => {
    const tr = el('tr');
    tr.append(el('td', 'name', r.label), el('td', 'num', r.total), el('td', 'num', r.unversioned), el('td', 'num', r.published));
    return tr;
  }));
  $('#watch-more-label').textContent = `All ${items.length} watched folders`;

  const host = $('#watched');
  host.replaceChildren();
  for (const root of summary) {
    const mine = items.filter((w) => w.root === root.path);
    if (!mine.length) continue;
    const group = el('div', 'watch-group');
    group.append(el('h3', 'watch-group-head', root.label));
    const grid = el('div', 'watch-grid');
    for (const item of mine) {
      const row = el('div', 'watch-row');
      const name = el('div', 'watch-name');
      const [cls, label] = WATCH_PILL[item.gitState];
      name.append(el('span', 'watch-dir', item.dir), el('span', cls, label));
      const meta = el('div', 'watch-meta');
      meta.append(el('span', null, item.days == null ? '—' : `${item.days} d`));
      if (item.texFiles) meta.append(el('span', 'watch-files', `${item.texFiles} .tex`));
      row.append(name, meta);
      grid.append(row);
    }
    group.append(grid);
    host.append(group);
  }
}

const REPO_PILL = {
  shipped: 'pill pill-ok',
  private: 'pill pill-mute',
  'no-remote': 'pill pill-stall',
  unpushed: 'pill pill-stall',
  unversioned: 'pill pill-nogit',
  missing: 'pill pill-hold',
  undeclared: 'pill pill-hold',
  quiet: 'pill pill-quiet',
  local: 'pill pill-local',
};

/** A repo's state pill. Published by evidence (a pushed remote) shows in blue. */
export function repoPill(repo) {
  const cls = repo.status === 'shipped' && repo.statusLabel !== 'Published' ? 'pill pill-accent' : REPO_PILL[repo.status] || 'pill pill-mute';
  return el('span', cls, repo.statusLabel);
}

function renderUndeclared(items) {
  const host = $('#undeclared');
  host.replaceChildren();
  host.hidden = !items.length;
  if (!items.length) return;

  const n = items.length;
  host.append(el('p', 'ask-lead',
    `${n} ${plural(n, 'project')} ${n === 1 ? 'has' : 'have'} no remote and no entry in config.json. ` +
    'Push one to publish it; it is picked up on its own. For the rest:'));

  for (const item of items) {
    const row = el('div', 'ask-row');

    const label = el('div', 'ask-name');
    label.append(el('b', null, item.dir));
    label.append(el('span', null,
      item.days == null ? '' : `${item.git.isRepo ? 'In git' : 'Not in git'}, last touched ${item.days} d ago`));
    row.append(label);

    const actions = el('div', 'ask-actions');
    const quiet = el('button', 'ghost', 'Go quiet');
    const local = el('button', 'ghost', 'Too small for a remote');
    quiet.type = local.type = 'button';
    quiet.title = 'Not now. Listed as Quiet; never nags.';
    local.title = 'Decided: this one lives locally. Listed as Local only; never nags.';
    quiet.addEventListener('click', () => decide(item, 'quiet', [quiet, local]));
    local.addEventListener('click', () => decide(item, 'local', [quiet, local]));
    actions.append(quiet, local);
    row.append(actions);

    host.append(row);
  }
}

/* ── Decisions ────────────────────────────────────────────────────────────
   The only writes the page makes. Main accepts them only for projects that
   are actually waiting on a decision, and never touches git. */

const DECISION_LABEL = { quiet: 'quiet', local: 'local only' };

async function decide(item, decision, buttons) {
  buttons.forEach((b) => { b.disabled = true; });
  try {
    await cc.decide({ root: item.root, dir: item.dir, decision });
    toast(`${item.dir} marked ${DECISION_LABEL[decision]}.`, () => undo(item));
    await onWrite();
  } catch (err) {
    toast(`Couldn't save that: ${err.message}`);
    buttons.forEach((b) => { b.disabled = false; });
  }
}

async function undo(item) {
  try {
    await cc.undo({ root: item.root, dir: item.dir });
    toast(`${item.dir} is back in Needs a decision.`);
    await onWrite();
  } catch (err) {
    toast(`Couldn't undo: ${err.message}`);
  }
}

/* All repos can be sorted by any column (click a header; again to reverse).
   Missing values sit at the bottom either way. The choice is remembered. */
const SORT_KEY = 'reposSort';
const COLUMNS = {
  name: { get: (r) => r.name, first: 'ascending' },
  state: { get: (r) => r.statusLabel, first: 'ascending' },
  branch: { get: (r) => r.git.branch, first: 'ascending' },
  commits: { get: (r) => r.git.totalCommits, first: 'descending' },
  month: { get: (r) => r.git.commitsThisMonth, first: 'descending' },
  last: { get: (r) => r.days, first: 'ascending' },   // fewest days: the latest commit first
};
let shownRepos = [];
let sort = (() => {
  try {
    const s = JSON.parse(localStorage.getItem(SORT_KEY));
    return COLUMNS[s?.key] && ['ascending', 'descending'].includes(s.dir) ? s : null;
  } catch {
    return null;
  }
})();

/** Quiet repos always sit at the bottom, whatever the sort. */
export function sortRepos(repos, by) {
  const quiet = (r) => r.status === 'quiet';
  if (!by) return [...repos.filter((r) => !quiet(r)), ...repos.filter(quiet)];
  const { get } = COLUMNS[by.key];
  const sign = by.dir === 'ascending' ? 1 : -1;
  const text = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  return [...repos].sort((a, b) => {
    if (quiet(a) !== quiet(b)) return quiet(a) - quiet(b);
    const x = get(a);
    const y = get(b);
    const gone = (v) => v == null || v === '';
    if (gone(x) || gone(y)) return gone(x) - gone(y);
    return sign * (typeof x === 'number' && typeof y === 'number' ? x - y : text.compare(String(x), String(y)));
  });
}

function paintSortHeaders() {
  for (const b of document.querySelectorAll('#repos .th-sort')) {
    const th = b.closest('th');
    if (sort?.key === b.dataset.sort) th.setAttribute('aria-sort', sort.dir);
    else th.removeAttribute('aria-sort');
  }
}

let sortWired = false;
function wireSort() {
  if (sortWired) return;
  sortWired = true;
  $('#repos thead').addEventListener('click', (e) => {
    const b = e.target.closest('.th-sort');
    if (!b) return;
    const key = b.dataset.sort;
    const dir = sort?.key === key
      ? (sort.dir === 'ascending' ? 'descending' : 'ascending')
      : COLUMNS[key].first;
    sort = { key, dir };
    localStorage.setItem(SORT_KEY, JSON.stringify(sort));
    renderRepos(shownRepos);
  });
}

function renderRepos(repos) {
  wireSort();
  shownRepos = repos;
  paintSortHeaders();
  const body = $('#repos tbody');
  body.replaceChildren();

  for (const repo of sortRepos(repos, sort)) {
    const tr = el('tr');

    tr.append(el('td', 'name', repo.name));

    const state = el('td');
    state.append(repoPill(repo));
    tr.append(state);

    tr.append(el('td', null, repo.git.branch || '—'));
    tr.append(el('td', 'num', repo.git.totalCommits ?? '—'));
    tr.append(el('td', 'num', repo.git.commitsThisMonth ?? '—'));
    tr.append(el('td', 'num', repo.days == null ? '—' : `${repo.days} d`));

    body.append(tr);
  }
}

/* ── Entry ────────────────────────────────────────────────────────────────── */

function renderDecisions(state) {
  const n = state.undeclared.length;
  $('#decide-count').textContent = String(n);
  $('#decide-text').textContent = n ? 'Below: keep it quiet, or decide it stays local.' : 'Nothing in a track root is waiting on you.';
  // Quiet repos are listed only at the bottom of All repos.
  for (const [key, status] of [['local', 'local']]) {
    const mine = state.repos.filter((r) => r.status === status);
    $(`#${key}-count`).textContent = String(mine.length);
    $(`#${key}-list`).replaceChildren(...mine.map((r) => {
      const li = el('li');
      li.append(el('span', null, r.name), el('span', 'muted', r.days == null ? '' : `${r.days} d`));
      return li;
    }));
  }
}

export function renderShipping(state, { refresh }) {
  onWrite = refresh;
  renderLastMileList($('#lastmile'), state.lastMile, state.generatedAt);
  renderDecisions(state);
  renderUndeclared(state.undeclared);
  const shelf = state.proof.shelf || [];
  $('#shelf-panel').hidden = !shelf.length;
  if (shelf.length) renderShelf({ shelf: $('#shelf'), legend: $('#shelf-legend'), note: $('#shelf-note') }, shelf);
  renderWatched(state.watched, state.watchSummary);
  renderProof(state.proof);
  renderLadder(state.ladder);
  renderResearch(state.research);
  renderRepos(state.repos);

  const gh = state.proof.github;
  $('#ghnote').textContent = !gh.enabled
    ? 'Offline: no network calls.'
    : gh.error
      ? `GitHub unreachable: ${gh.error}`
      : `GitHub: ${gh.publicRepos} public repos, ${gh.stars} stars.`;
}

/** The header stamp: when git was last read. */
export function shippingStamp(state) {
  const at = new Date(state.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  return `Git read ${at}`;
}
