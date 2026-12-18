// The shell: theme, routes, shortcuts, setup and refresh (SPECS 3.5, 4).
// Views draw themselves; this decides which one shows and when data reloads.

import { $, el, toast } from './dom.js';
import { renderShipping, shippingStamp } from './views/shipping.js';
import { initOverview, renderOverview, renderOverviewState, renderSuggestions } from './views/overview.js';
import { initProjectView, showProject, leaveProject } from './views/project.js';
import { initPlan, refreshPlan } from './views/plan.js';
import { openNewProject } from './views/project-forms.js';
import { initSettings, loadSettingsView } from './views/settings.js';
import { initChat, toggleChat } from './components/chat.js';
import { initSky } from './components/sky.js';
import { initArtwork } from './components/artwork.js';
import {
  P, loadProjects, loadSuggestions, onProjectsChanged, activeProjects, archivedProjects, findProject, editingDisabled, hueClass, change, beforeIdFor,
} from './projects.js';
import { daysBetween } from './dates.js';
import { cc } from './cc.js';

/* ── Theme ─────────────────────────────────────────────────────────────────
   No stored preference means "follow the OS"; the toggle only pins an
   override once you actually ask for one. */

const applyTheme = (theme) => {
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
};

applyTheme(localStorage.getItem('theme'));

$('#theme').addEventListener('click', () => {
  const osDark = matchMedia('(prefers-color-scheme: dark)').matches;
  const current = document.documentElement.dataset.theme || (osDark ? 'dark' : 'light');
  const next = current === 'dark' ? 'light' : 'dark';
  localStorage.setItem('theme', next);
  applyTheme(next);
});

/* ── Routes ───────────────────────────────────────────────────────────────── */

const ROUTES = { overview: 'Overview', shipping: 'Shipping', settings: 'Settings' };
let lastView = null;
const since = { text: null, gone: false };
let inSetup = false;
let hasData = false;

/** { view, id, milestone }: #/overview, #/shipping, #/p/<id>, #/p/<id>/m/<milestoneId>; anything else is Overview. */
function currentRoute() {
  const p = location.hash.match(/^#\/p\/([a-z0-9-]+)(?:\/m\/([a-z0-9-]+))?$/);
  if (p) return { view: 'project', id: p[1], milestone: p[2] || null };
  const m = location.hash.match(/^#\/([a-z]+)$/);
  return { view: m && ROUTES[m[1]] ? m[1] : 'overview', id: null };
}

function route({ fresh = false } = {}) {
  const r = currentRoute();
  for (const view of document.querySelectorAll('[data-view]')) {
    // As in v1, Shipping stays hidden until there is data, rather than showing empty panels.
    view.hidden = inSetup || view.dataset.view !== r.view || (view.dataset.view === 'shipping' && !hasData);
  }
  const key = r.view === 'project' ? `p/${r.id}` : r.view;
  for (const link of document.querySelectorAll('[data-route]')) {
    if (link.dataset.route === key) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  // The since line belongs to the first look at Overview; leaving it retires the line (SPECS 8.7).
  if (r.view !== 'overview' && since.text) since.gone = true;
  $('#since').hidden = since.gone || !since.text || r.view !== 'overview' || inSetup;
  const title = r.view === 'project' ? findProject(r.id)?.name || 'Project' : ROUTES[r.view];
  $('#view-title').textContent = title;
  document.title = `${title} · Command Center`;
  if (r.view !== 'project') leaveProject();
  // Settings re-reads settings.json each time it opens, not on every repaint.
  if (r.view === 'settings' && lastView !== 'settings' && !inSetup) loadSettingsView();
  lastView = inSetup ? null : r.view;
  if (r.view === 'project' && !inSetup) {
    showProject(r.id, { fresh, milestone: r.milestone });
    // The milestone part is a one-time instruction: drop it so a later repaint doesn't reopen the row.
    if (r.milestone) history.replaceState(null, '', `#/p/${r.id}`);
  }
}

window.addEventListener('hashchange', () => route());

/* ── Sidebar projects and the projects.json banner (SPECS 3.3, 4) ─────────── */

const DOT_LABEL = { overdue: 'Something is overdue', soon: 'Due within 7 days' };

function projectLink(p) {
  const a = el('a', `side-link side-project ${hueClass(p.id)}`);
  a.href = `#/p/${p.id}`;
  a.dataset.route = `p/${p.id}`;
  a.dataset.id = p.id;
  if (!p.archived && !editingDisabled()) {
    a.draggable = true;
    a.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
  }
  const sq = el('span', 'psq');
  sq.setAttribute('aria-hidden', 'true');
  if (P.dots[p.id]) a.title = DOT_LABEL[P.dots[p.id]];
  a.append(sq, el('span', 'side-project-name', p.name));
  if (p.deadline && P.today && !p.archived) {
    const d = daysBetween(P.today, p.deadline);
    const left = el('span', `side-left${d < 0 ? ' is-overdue' : ''}`, d < 0 ? `${-d} d over` : `${d} d`);
    left.title = d < 0 ? `Deadline passed ${-d} days ago` : `${d} days to the deadline`;
    a.append(left);
  }
  return a;
}

function paintProjects() {
  // A repaint replaces the links; keep keyboard focus on the same project.
  const focused = document.activeElement?.closest?.('.side-project')?.dataset.id;
  const active = activeProjects();
  $('#side-projects').replaceChildren(...(active.length ? active.map(projectLink) : [el('p', 'side-empty', P.invalid ? 'projects.json needs fixing' : 'No projects yet')]));
  const archived = archivedProjects();
  $('#side-archived').hidden = !archived.length;
  $('#side-archived-count').textContent = String(archived.length);
  $('#side-archived-list').replaceChildren(...archived.map(projectLink));
  if (focused) document.querySelector(`.side-project[data-id="${focused}"]`)?.focus();
  $('#new-project').disabled = editingDisabled();

  const banner = $('#projects-error');
  banner.hidden = !P.invalid;
  if (P.invalid) banner.textContent = `projects.json has a problem: ${P.invalid}. Project editing is off until it's fixed; the app won't write to it.`;

  renderSuggestions();
  route();
}

onProjectsChanged(paintProjects);
onProjectsChanged(refreshPlan);

/* ── Project order (SPECS 4) ──────────────────────────────────────────────
   Drag a project in the sidebar, or Alt+Up / Alt+Down on a focused one. Edit
   project has the same as a Position list, for a single click. */

async function moveProjectTo(id, beforeId, { announce = false } = {}) {
  const p = findProject(id);
  if (!p || editingDisabled()) return;
  try {
    await change(() => cc.projects.move({ baseVersion: P.version, id, beforeId }));
    if (announce) {
      const ids = activeProjects().map((x) => x.id);
      toast(`${p.name} moved to ${ids.indexOf(id) + 1} of ${ids.length}.`);
    }
  } catch (err) {
    toast(err.message);
  }
}

const sideList = $('#side-projects');
let dragId = null;

function clearDrop() {
  for (const a of sideList.querySelectorAll('.drop-before, .drop-after')) a.classList.remove('drop-before', 'drop-after');
}

sideList.addEventListener('keydown', (e) => {
  const a = e.target.closest?.('.side-project[draggable="true"]');
  if (!a || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  e.preventDefault();
  const ids = activeProjects().map((x) => x.id);
  const to = ids.indexOf(a.dataset.id) + (e.key === 'ArrowUp' ? -1 : 1);
  if (to < 0 || to >= ids.length) return;
  moveProjectTo(a.dataset.id, beforeIdFor(ids, a.dataset.id, to), { announce: true });
});

sideList.addEventListener('dragstart', (e) => {
  const a = e.target.closest?.('.side-project[draggable="true"]');
  if (!a) return;
  dragId = a.dataset.id;
  a.classList.add('is-dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', a.dataset.id);
});

sideList.addEventListener('dragover', (e) => {
  if (!dragId) return;
  const a = e.target.closest?.('.side-project[draggable="true"]');
  if (!a) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  const r = a.getBoundingClientRect();
  const after = e.clientY > r.top + r.height / 2;
  clearDrop();
  if (a.dataset.id !== dragId) a.classList.add(after ? 'drop-after' : 'drop-before');
});

sideList.addEventListener('drop', (e) => {
  if (!dragId) return;
  const a = e.target.closest?.('.side-project[draggable="true"]');
  e.preventDefault();
  const id = dragId;
  const after = a?.classList.contains('drop-after');
  clearDrop();
  if (!a || a.dataset.id === id) return;
  const ids = activeProjects().map((x) => x.id);
  const target = ids.indexOf(a.dataset.id);
  let to = after ? target + 1 : target;
  if (ids.indexOf(id) < to) to -= 1;   // removing it first shifts the rest up
  if (to === ids.indexOf(id)) return;
  moveProjectTo(id, beforeIdFor(ids, id, to));
});

sideList.addEventListener('dragend', () => {
  dragId = null;
  clearDrop();
  sideList.querySelector('.is-dragging')?.classList.remove('is-dragging');
});

/* Archived: a fold under the projects that remembers whether it was open. */
const archivedFold = $('#side-archived');
archivedFold.open = localStorage.getItem('archivedOpen') === '1';
archivedFold.addEventListener('toggle', () => localStorage.setItem('archivedOpen', archivedFold.open ? '1' : '0'));

$('#new-project').addEventListener('click', () => { if (!editingDisabled()) openNewProject(); });

/* ── Refresh ──────────────────────────────────────────────────────────────
   One refresh at a time. A request that arrives mid-refresh runs once more
   afterwards, so the last change is always picked up and nothing stacks.
   Old data stays on screen while new data loads. */

const FOCUS_MIN_MS = 30_000;
let running = null;
let again = false;
let lastRefresh = 0;

async function refreshOnce() {
  $('#stamp').textContent = hasData ? 'refreshing…' : 'reading git…';
  const [state, heat] = await Promise.allSettled([
    cc.state.get(),
    cc.heatmap.get(),
    loadProjects().catch((err) => showProjectsReadError(err)),
    loadSuggestions(),
  ]);

  if (state.status === 'fulfilled') {
    renderShipping(state.value, { refresh });
    renderOverviewState(state.value);
    $('#stamp').textContent = shippingStamp(state.value);
    $('#error').hidden = true;
    if (!hasData) {
      hasData = true;
      route();
      cc.since.get().then(({ line }) => {
        if (!line || since.gone) return;
        since.text = line;
        $('#since').textContent = line;
        route();
      }, () => {});
    }
  } else {
    const box = $('#error');
    box.textContent = `Couldn't read state: ${state.reason.message}. Check that config.json is valid JSON and that repoRoot points at your repos.`;
    box.hidden = false;
    $('#stamp').textContent = 'read failed';
  }

  renderOverview(heat.status === 'fulfilled' ? { value: heat.value } : { error: heat.reason.message });
  lastRefresh = Date.now();
  if (currentRoute().view === 'project') route({ fresh: true });
}

function showProjectsReadError(err) {
  const banner = $('#projects-error');
  banner.textContent = `Couldn't read projects.json: ${err.message}`;
  banner.hidden = false;
}

/**
 * A change on disk. projects.json alone needs no git: reload projects and
 * suggestions only. Anything touching config.json gets the full refresh.
 */
async function onDiskChange(names) {
  if (inSetup) return;
  if (names.length && names.every((n) => n === 'projects.json')) {
    await loadProjects().catch(showProjectsReadError);
    loadSuggestions();
  } else {
    refresh();
  }
}

function refresh() {
  if (inSetup) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await refreshOnce();
    } while (again);
  })().finally(() => { running = null; });
  return running;
}

/* ── Shortcuts and triggers ───────────────────────────────────────────────── */

document.addEventListener('keydown', (e) => {
  if (e.key === 'F5') {
    e.preventDefault();
    refresh();
  } else if (e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && (e.key === '1' || e.key === '2')) {
    e.preventDefault();
    location.hash = e.key === '1' ? '#/overview' : '#/shipping';
  } else if (e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    toggleChat();
  }
});

$('#refresh').addEventListener('click', () => refresh());

window.addEventListener('focus', () => {
  if (Date.now() - lastRefresh >= FOCUS_MIN_MS) refresh();
});

cc.onChanged(onDiskChange);

/* ── Setup ──────────────────────────────────────────────────────────────────
   First run with no config.json in the default folder, or a saved folder that
   has gone missing: ask for the folder before anything else (SPECS 3.1). */

function showSetup(status) {
  inSetup = true;
  route();
  const section = $('#setup');
  if (status.missing) {
    $('#setup-sub').textContent =
      `The data folder ${status.missing} no longer has a config.json. Choose the folder that holds it now.`;
  }
  $('#stamp').textContent = 'no data folder';
  section.hidden = false;

  const pick = (run) => async () => {
    const error = $('#setup-error');
    error.hidden = true;
    try {
      const result = await run();
      if (!result.chosen) return;
      section.hidden = true;
      inSetup = false;
      route();
      await refresh();
      if (result.existing) toast('That folder already had a config.json, so Command Center is using it.');
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
  };
  $('#setup-create').addEventListener('click', pick(() => cc.setup.create()));
  $('#setup-choose').addEventListener('click', pick(() => cc.setup.choose()));
}

/* ── Start ────────────────────────────────────────────────────────────────── */

initSky();
initArtwork();
initOverview();
initPlan();
initProjectView();
initSettings();
initChat();
const status = await cc.setup.status();
$('#git-missing').hidden = status.gitFound !== false;
if (status.needsSetup) {
  showSetup(status);
} else {
  route();
  refresh();
}
