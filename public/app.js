// The shell: theme, routes, shortcuts, setup and refresh (SPECS 3.5, 4).
// Views draw themselves; this decides which one shows and when data reloads.

import { $ } from './dom.js';
import { renderShipping, shippingStamp } from './views/shipping.js';
import { initOverview, renderOverview } from './views/overview.js';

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

const ROUTES = { overview: 'Overview', shipping: 'Shipping' };
let inSetup = false;
let hasData = false;

function currentRoute() {
  const m = location.hash.match(/^#\/([a-z]+)/);
  return m && ROUTES[m[1]] ? m[1] : 'overview';
}

function route() {
  const r = currentRoute();
  for (const view of document.querySelectorAll('[data-view]')) {
    // As in v1, Shipping stays hidden until there is data, rather than showing empty panels.
    view.hidden = inSetup || view.dataset.view !== r || (view.dataset.view === 'shipping' && !hasData);
  }
  for (const link of document.querySelectorAll('[data-route]')) {
    if (link.dataset.route === r) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('#view-title').textContent = ROUTES[r];
  document.title = `${ROUTES[r]} · Command Center`;
}

window.addEventListener('hashchange', route);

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
  const [state, heat] = await Promise.allSettled([window.cc.state.get(), window.cc.heatmap.get()]);

  if (state.status === 'fulfilled') {
    renderShipping(state.value, { refresh });
    $('#stamp').textContent = shippingStamp(state.value);
    $('#error').hidden = true;
    if (!hasData) {
      hasData = true;
      route();
    }
  } else {
    const box = $('#error');
    box.textContent = `Couldn't read state: ${state.reason.message}. Check that config.json is valid JSON and that repoRoot points at your repos.`;
    box.hidden = false;
    $('#stamp').textContent = 'read failed';
  }

  renderOverview(heat.status === 'fulfilled' ? { value: heat.value } : { error: heat.reason.message });
  lastRefresh = Date.now();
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
  }
});

$('#refresh').addEventListener('click', () => refresh());

window.addEventListener('focus', () => {
  if (Date.now() - lastRefresh >= FOCUS_MIN_MS) refresh();
});

window.cc.onChanged(() => refresh());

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

  $('#setup-choose').addEventListener('click', async () => {
    const error = $('#setup-error');
    error.hidden = true;
    try {
      const result = await window.cc.setup.choose();
      if (!result.chosen) return;
      section.hidden = true;
      inSetup = false;
      route();
      await refresh();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
  });
}

/* ── Start ────────────────────────────────────────────────────────────────── */

initOverview();
const status = await window.cc.setup.status();
if (status.needsSetup) {
  showSetup(status);
} else {
  route();
  refresh();
}
