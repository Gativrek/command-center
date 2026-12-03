const $ = (sel) => document.querySelector(sel);

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

const plural = (n, word) => `${word}${n === 1 ? '' : 's'}`;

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

/* ── Render ───────────────────────────────────────────────────────────────── */

function renderLastMile(items) {
  const host = $('#lastmile');
  host.replaceChildren();

  if (!items.length) {
    const clear = el('div', 'clear');
    clear.append(
      el('b', null, 'All clear'),
      el('span', null, 'Nothing finished is sitting unshipped. This is the state to keep it in.')
    );
    host.append(clear);
    return;
  }

  for (const item of items) {
    const row = el('div', 'item');

    const count = el('div', 'count');
    count.append(
      el('b', null, item.days ?? '—'),
      el('span', null, item.days === 1 ? 'day still' : 'days still')
    );

    const body = el('div', 'item-body');
    body.append(el('h3', null, item.title));
    if (item.blocker) body.append(el('p', 'blocker', item.blocker));

    if (item.action && item.actionIsCommand) {
      const cmd = el('div', 'cmd');
      cmd.append(el('code', null, item.action));
      body.append(cmd);
    } else if (item.action) {
      const step = el('div', 'step');
      step.append(el('span', 'step-label', 'Next'), el('span', null, item.action));
      body.append(step);
    }
    if (item.note) body.append(el('p', 'item-note', item.note));

    row.append(count, body);
    host.append(row);
  }
}

function metric(value, label) {
  const node = el('div', value ? 'metric' : 'metric is-zero');
  node.append(el('b', null, String(value)), el('span', null, label));
  return node;
}

function renderProof(proof) {
  const host = $('#proof');
  host.replaceChildren();

  const metrics = el('div', 'metrics');
  metrics.append(
    // "Published", not "public": offline we can see a remote exists, not that
    // the remote is public. Enable the GitHub check to verify the real number.
    metric(proof.liveRepos, 'published repos'),
    // Deliberately the public count, not the total. This panel measures what's
    // visible; counting private commits here would flatter and mislead.
    metric(proof.publicCommitsThisMonth, 'public commits this month'),
    metric(proof.writingPublished, 'published writing')
  );
  host.append(metrics);

  const hidden = proof.commitsThisMonth - proof.publicCommitsThisMonth;
  if (hidden > 0) {
    host.append(
      el('p', 'sub', `${proof.commitsThisMonth} commits this month across all repos — ${hidden} of them in private repos, where no one can see them.`)
    );
  }

  if (proof.liveRepoNames.length) {
    const live = el('div', 'listing');
    live.append(el('h4', null, 'Clickable today'));
    const ul = el('ul');
    for (const name of proof.liveRepoNames) ul.append(el('li', null, name));
    live.append(ul);
    host.append(live);
  }

  if (proof.writingAccepted?.length) {
    const acc = el('div', 'listing');
    acc.append(el('h4', null, 'Accepted, awaiting publication'));
    const ul = el('ul');
    for (const w of proof.writingAccepted) ul.append(el('li', null, w));
    acc.append(ul);
    host.append(acc);
  }

  if (proof.writingInProgress.length) {
    const wip = el('div', 'listing');
    wip.append(el('h4', null, 'Written, not published'));
    const ul = el('ul');
    for (const w of proof.writingInProgress) ul.append(el('li', null, w));
    wip.append(ul);
    host.append(wip);
  }

  if (proof.hiddenByNda.length) {
    const nda = el('div', 'nda');
    nda.append(el('span', 'pill pill-hold', 'Invisible — NDA'));
    nda.append(
      el('p', null, `${proof.hiddenByNda.join(' · ')}. Real experience no one can verify. This is the gap the public repos above exist to close.`)
    );
    host.append(nda);
  }
}

function renderLadder(rungs) {
  const host = $('#ladder');
  host.replaceChildren();

  rungs.forEach((rung, i) => {
    const li = el('li', rung.state);
    li.append(el('div', 'rung-n', String(i + 1).padStart(2, '0')));

    const body = el('div');
    const head = el('div');
    head.style.display = 'flex';
    head.style.gap = '8px';
    head.style.alignItems = 'center';
    head.append(el('span', 'rung-name', rung.rung));
    if (rung.state === 'current') head.append(el('span', 'pill pill-ok', 'Here'));
    if (rung.state === 'done') head.append(el('span', 'pill pill-mute', 'Done'));
    body.append(head);
    if (rung.detail) body.append(el('p', 'rung-detail', rung.detail));

    li.append(body);
    host.append(li);
  });
}

const RESEARCH_PILL = {
  active: ['pill pill-ok', 'Active'],
  complete: ['pill pill-hold', 'Done · unpublished'],
  published: ['pill pill-ok', 'Published'],
  paused: ['pill pill-mute', 'Paused'],
};

function renderResearch(items) {
  const host = $('#research');
  host.replaceChildren();

  for (const item of items) {
    const wrap = el('div');
    const line = el('div', 'res');
    const [cls, label] = RESEARCH_PILL[item.state] || ['pill pill-mute', item.state];
    line.append(el('span', null, item.title), el('span', cls, label));
    wrap.append(line);
    if (item.detail) wrap.append(el('p', 'res-detail', item.detail));
    host.append(wrap);
  }
}

const WATCH_PILL = {
  unversioned: ['pill pill-hold', 'Not in git'],
  'local-git': ['pill pill-mute', 'Local git only'],
  published: ['pill pill-ok', 'Published'],
};

/**
 * Watched roots are reported, never judged — no counters, no stall colouring.
 * The one signal worth carrying is "not in git", because nothing can become
 * public proof-of-work until it's versioned.
 */
function renderWatched(items, summary) {
  const section = $('#watch-section');
  section.hidden = !items.length;
  if (!items.length) return;

  $('#watch-title').textContent = 'Watched';
  $('#watch-sub').textContent =
    'Reported, never judged — nothing here counts as stalled. Promote one into config.json to start tracking it.';

  const host = $('#watched');
  host.replaceChildren();

  // One group per watch root. Each root gets its own heading and counts, so
  // projects from C:/Data/Projects never appear under the LaTeX heading.
  for (const root of summary) {
    const mine = items.filter((w) => w.root === root.path);
    if (!mine.length) continue;

    const group = el('div', 'watch-group');
    const head = el('div', 'watch-group-head');
    head.append(
      el('h3', null, root.label),
      el('span', null, `${root.total} · ${root.published} published · ${root.unversioned} not in git`)
    );
    group.append(head);

    const grid = el('div', 'watch-grid');
    for (const item of mine) {
      const row = el('div', 'watch-row');

      const name = el('div', 'watch-name');
      name.append(el('span', 'watch-dir', item.dir));
      const [cls, label] = WATCH_PILL[item.gitState];
      name.append(el('span', cls, label));
      row.append(name);

      const meta = el('div', 'watch-meta');
      meta.append(el('span', null, item.days == null ? '—' : `${item.days}d`));
      if (item.texFiles) meta.append(el('span', 'watch-files', `${item.texFiles} .tex`));
      row.append(meta);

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
  missing: 'pill pill-hold',
  undeclared: 'pill pill-hold',
  quiet: 'pill pill-mute',
  local: 'pill pill-mute',
};

function renderUndeclared(items) {
  const host = $('#undeclared');
  host.replaceChildren();
  host.hidden = !items.length;
  if (!items.length) return;

  const n = items.length;
  const head = el('div', 'ask-head');
  head.append(
    el('span', 'pill pill-hold', 'Needs a decision'),
    el('p', null,
      `${n} ${plural(n, 'project')} ${n === 1 ? 'has' : 'have'} no remote and no entry in config.json. ` +
      `To make one public, push it — it's picked up automatically. For the rest:`)
  );
  host.append(head);

  for (const item of items) {
    const row = el('div', 'ask-row');

    const label = el('div', 'ask-name');
    label.append(el('b', null, item.dir));
    label.append(el('span', null,
      item.days == null ? '' : `${item.git.isRepo ? 'git' : 'not in git'} · last touched ${item.days}d ago`));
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
    await window.cc.decide({ root: item.root, dir: item.dir, decision });
    toast(`${item.dir} marked ${DECISION_LABEL[decision]}.`, () => undo(item));
    await load();
  } catch (err) {
    toast(`Couldn't save that: ${err.message}`);
    buttons.forEach((b) => { b.disabled = false; });
  }
}

async function undo(item) {
  try {
    await window.cc.undo({ root: item.root, dir: item.dir });
    toast(`${item.dir} is back in Needs a decision.`);
    await load();
  } catch (err) {
    toast(`Couldn't undo: ${err.message}`);
  }
}

let toastTimer;
function toast(message, onUndo) {
  const box = $('#toast');
  box.replaceChildren(el('span', null, message));
  if (onUndo) {
    const btn = el('button', 'toast-undo', 'Undo');
    btn.type = 'button';
    btn.addEventListener('click', () => { box.hidden = true; onUndo(); });
    box.append(btn);
  }
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, onUndo ? 8000 : 4000);
}

function renderRepos(repos) {
  const body = $('#repos tbody');
  body.replaceChildren();

  for (const repo of repos) {
    const tr = el('tr');

    tr.append(el('td', 'name', repo.name));

    const state = el('td');
    state.append(el('span', REPO_PILL[repo.status] || 'pill pill-mute', repo.statusLabel));
    state.append(el('span', null, ''));
    tr.append(state);

    tr.append(el('td', null, repo.git.branch || '—'));
    tr.append(el('td', 'num', repo.git.totalCommits ?? '—'));
    tr.append(el('td', 'num', repo.git.commitsThisMonth ?? '—'));
    tr.append(el('td', 'num', repo.days == null ? '—' : `${repo.days}d`));

    body.append(tr);
  }
}

/* ── Load ─────────────────────────────────────────────────────────────────── */

async function load() {
  try {
    const state = await window.cc.state.get();
    $('#error').hidden = true;

    renderLastMile(state.lastMile);
    renderUndeclared(state.undeclared);
    renderWatched(state.watched, state.watchSummary);
    renderProof(state.proof);
    renderLadder(state.ladder);
    renderResearch(state.research);
    renderRepos(state.repos);

    const stalled = state.lastMile.length;
    $('#stamp').textContent = stalled
      ? `${stalled} ${plural(stalled, 'item')} waiting · read ${new Date(state.generatedAt).toLocaleTimeString()}`
      : `all clear · read ${new Date(state.generatedAt).toLocaleTimeString()}`;

    const gh = state.proof.github;
    $('#ghnote').textContent = !gh.enabled
      ? 'Offline mode — no network calls.'
      : gh.error
        ? `GitHub unreachable: ${gh.error}`
        : `GitHub: ${gh.publicRepos} public repos · ${gh.stars} stars.`;

    $('#main').hidden = false;
  } catch (err) {
    const box = $('#error');
    box.textContent = `Couldn't read state: ${err.message}. Check that config.json is valid JSON and that repoRoot points at your repos.`;
    box.hidden = false;
  }
}

/* ── Setup ──────────────────────────────────────────────────────────────────
   First run with no config.json in the default folder, or a saved folder that
   has gone missing: ask for the folder before anything else (SPECS 3.1). */

async function showSetup(status) {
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
      $('#stamp').textContent = 'reading git…';
      await load();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
  });
}

const status = await window.cc.setup.status();
if (status.needsSetup) showSetup(status);
else load();
