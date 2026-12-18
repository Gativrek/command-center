import { readProject, discoverProjects, normPath, mainLanguage } from './git.js';

const DAY = 86400000;

// How many projects are read at once. Each read spawns five git processes, so
// this caps the system at ~40 concurrent spawns rather than ~120.
export const CONCURRENCY = 8;

export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export function daysSince(iso, now = Date.now()) {
  if (!iso) return null;
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / DAY));
}

const LABELS = {
  missing: 'Folder not found',
  private: 'Private by design',
  unversioned: 'Not in git',
  'no-remote': 'Never published',
  unpushed: 'Unpushed commits',
  shipped: 'Published',
  undeclared: 'Undeclared',
  quiet: 'Quiet',
  local: 'Local only',
};

// Decisions made from the page's buttons. Both silence a project; neither is
// permanent — if the project later gets a remote, the evidence wins.
const QUIETED = new Set(['quiet', 'local']);

/**
 * Roots are declared with a mode:
 *   track — the full rules.
 *   watch — reported, never judged. Nothing here stalls or nags until you
 *           promote it by naming it in repos[].
 */
export function normalizeRoots(cfg) {
  if (Array.isArray(cfg.roots) && cfg.roots.length) {
    return cfg.roots.map((r) => ({ mode: 'track', label: r.path, ...r }));
  }
  // v1 configs named a single repoRoot. A new config may have no root yet.
  return typeof cfg.repoRoot === 'string' && cfg.repoRoot ? [{ path: cfg.repoRoot, mode: 'track', label: 'Code' }] : [];
}

function rootOf(roots, project) {
  return roots.find((r) => normPath(r.path) === normPath(project.root)) || roots[0];
}

/**
 * Published = the work exists on a remote. Unpushed commits on top of that are
 * a separate fact ("3 not pushed"), not a reason to stop counting the repo —
 * otherwise a public repo vanishes from proof-of-work exactly while you're
 * actively working on it.
 */
export function isPublished(info) {
  return info.isRepo && !!info.remoteUrl;
}

/**
 * Intent is declared — or evidenced.
 *
 * The asymmetry matters. A *missing* remote is ambiguous: finance-app has none
 * on purpose. A *present* remote is not ambiguous: you pushed it somewhere.
 * So a repo with a remote is treated as public without asking, while a
 * remote-less one still needs you to say what it is.
 */
function classify(project, info) {
  if (!info.exists) return { status: 'missing', stalled: false };
  if (project.visibility === 'private') return { status: 'private', stalled: false };
  // "Quiet" / "local only" hold until the project is pushed somewhere; after
  // that it's published, and the old answer no longer describes it.
  if (QUIETED.has(project.visibility) && !isPublished(info)) {
    return { status: project.visibility, stalled: false };
  }
  if (!info.isRepo) return { status: 'unversioned', stalled: true };
  if (!info.remoteUrl) return { status: 'no-remote', stalled: true };
  if (info.ahead > 0) return { status: 'unpushed', stalled: true };
  return { status: 'shipped', stalled: false };
}

function blockerFor(status, info) {
  if (status === 'unversioned') return 'Not in git yet, so nothing to publish';
  if (status === 'no-remote') return 'No remote, never pushed anywhere';
  if (status === 'unpushed') return `${info.ahead} commit${info.ahead === 1 ? '' : 's'} not pushed`;
  return null;
}

function shipActionFor(project, info, status) {
  if (project.shipAction && status !== 'unpushed') return project.shipAction;
  if (status === 'unversioned') return `cd "${info.path}" && git init && git add -A && git commit -m "initial"`;
  if (status === 'unpushed') return `git -C "${info.path}" push`;
  return null;
}

function track(project, info, roots, now, extra = {}) {
  const { status, stalled } = classify(project, info);
  return {
    ...project,
    ...extra,
    git: info,
    status,
    statusLabel: LABELS[status] + (extra.inferred && status === 'shipped' ? ' · auto' : ''),
    stalled,
    // Days since work stopped, not days since ready. A proxy Gabriel chose
    // deliberately (2026-07-16) — see README.
    days: daysSince(info.lastActivity, now),
    shipAction: shipActionFor(project, info, status),
    rootLabel: rootOf(roots, project).label,
  };
}

async function fetchGithub(cfg) {
  if (!cfg.github?.enabled) return { enabled: false };
  try {
    const res = await fetch(
      `https://api.github.com/users/${cfg.github.user}/repos?per_page=100&type=owner`,
      { headers: { 'User-Agent': 'command-center' }, signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) return { enabled: true, error: `GitHub returned ${res.status}` };
    const repos = await res.json();
    const pub = repos.filter((r) => !r.private && !r.fork);
    return {
      enabled: true,
      publicRepos: pub.length,
      stars: pub.reduce((n, r) => n + r.stargazers_count, 0),
    };
  } catch (err) {
    return { enabled: true, error: err.message };
  }
}

export async function buildState(cfg, now = Date.now()) {
  const roots = normalizeRoots(cfg);
  const rootPaths = new Set(roots.map((r) => normPath(r.path)));
  const declaredList = (cfg.repos || []).map((r) => ({ ...r, root: r.root || roots[0]?.path }));

  const key = (root, dir) => `${normPath(root)}::${dir}`;
  const declaredKeys = new Set(declaredList.map((r) => key(r.root, r.dir)));

  // ── Discovery (cheap, synchronous) ──────────────────────────────────────
  const discovered = [];
  for (const root of roots) {
    // Every *other* root is excluded, so a parent root never re-lists a child.
    const exclude = new Set([...rootPaths].filter((p) => p !== normPath(root.path)));
    for (const dir of discoverProjects(root.path, { exclude })) {
      if (!declaredKeys.has(key(root.path, dir))) discovered.push({ root, dir });
    }
  }

  // ── Read every project concurrently (the expensive part) ────────────────
  const [declaredInfo, discoveredInfo] = await Promise.all([
    mapLimit(declaredList, CONCURRENCY, (p) => readProject(p.root, p.dir)),
    mapLimit(discovered, CONCURRENCY, ({ root, dir }) => readProject(root.path, dir)),
  ]);

  const declared = declaredList.map((p, i) => track(p, declaredInfo[i], roots, now));

  const inferred = [];   // track root, has a remote → public by evidence
  const undeclared = []; // track root, no remote → only you can say
  const watched = [];    // watch root → reported, never judged

  discovered.forEach(({ root, dir }, i) => {
    {
      const info = discoveredInfo[i];
      const base = { dir, name: dir, root: root.path, rootLabel: root.label };

      if (root.mode === 'watch') {
        const gitState = !info.isRepo ? 'unversioned' : isPublished(info) ? 'published' : 'local-git';
        watched.push({
          ...base,
          git: info,
          gitState,
          days: daysSince(info.lastActivity, now),
          texFiles: info.texFiles || 0,
        });
      } else if (isPublished(info)) {
        inferred.push(track({ ...base, visibility: 'public' }, info, roots, now, { inferred: true }));
      } else {
        undeclared.push({
          ...base,
          git: info,
          status: 'undeclared',
          statusLabel: LABELS.undeclared,
          stalled: false,
          days: daysSince(info.lastActivity, now),
          snippet: `{ "root": "${root.path}", "dir": "${dir}", "name": "${dir}", "visibility": "public" }`,
        });
      }
    }
  });
  watched.sort((a, b) => (a.days ?? 1e9) - (b.days ?? 1e9));

  const tracked = [...declared, ...inferred];

  // ── Last mile ───────────────────────────────────────────────────────────
  const stalls = (cfg.stalls || []).map((s) => ({ ...s, days: daysSince(s.since, now) }));

  const lastMile = [
    ...tracked.filter((r) => r.stalled).map((r) => ({
      kind: 'repo',
      title: r.name,
      action: r.shipAction,
      actionIsCommand: true,
      blocker: blockerFor(r.status, r.git),
      days: r.days,
      note: r.note,
    })),
    // A hand-written stall is usually a human step ("pay the fee"), not a
    // command — rendering prose behind a $ prompt would imply you can run it.
    ...stalls.map((s) => ({
      kind: 'manual',
      title: s.title,
      action: s.action,
      actionIsCommand: s.actionIsCommand ?? false,
      blocker: s.blocker,
      days: s.days,
      note: s.note,
    })),
  ].sort((a, b) => (b.days ?? 0) - (a.days ?? 0));

  // ── Proof of work ───────────────────────────────────────────────────────
  // Every published repo across every root, declared, inferred or watched.
  const allProjects = [...tracked, ...undeclared, ...watched];
  // Quiet / local-only projects that later got a remote count too — the push
  // is newer evidence than the button.
  const published = allProjects.filter((p) => p.visibility !== 'private' && isPublished(p.git));
  const commitsIn = (list) => list.reduce((n, p) => n + (p.git.commitsThisMonth || 0), 0);
  // The shipped shelf (SPECS 5.6): one book per published project.
  const languages = await mapLimit(published, CONCURRENCY, (p) => (p.git.isRepo ? mainLanguage(p.git.path) : null));
  const shelf = published.map((p, i) => ({ name: p.name, commits: p.git.totalCommits ?? 0, language: languages[i] }));

  return {
    generatedAt: new Date(now).toISOString(),
    roots,
    lastMile,
    undeclared,
    watched,
    watchSummary: roots
      .filter((r) => r.mode === 'watch')
      .map((r) => {
        const mine = watched.filter((w) => w.root === r.path);
        return {
          label: r.label,
          path: r.path,
          total: mine.length,
          unversioned: mine.filter((w) => w.gitState === 'unversioned').length,
          published: mine.filter((w) => w.gitState === 'published').length,
        };
      }),
    repos: [...tracked, ...undeclared],
    proof: {
      liveRepos: published.length,
      liveRepoNames: published.map((p) => p.name),
      commitsThisMonth: commitsIn(allProjects),
      publicCommitsThisMonth: commitsIn(published),
      writingPublished: cfg.proof?.writingPublished ?? 0,
      // Accepted (and often presented) but not yet in proceedings / a journal.
      // More than in-progress, not yet countable as published.
      writingAccepted: cfg.proof?.writingAccepted ?? [],
      writingInProgress: cfg.proof?.writingInProgress ?? [],
      hiddenByNda: cfg.proof?.hiddenByNda ?? [],
      shelf,
      github: await fetchGithub(cfg),
    },
    ladder: cfg.ladder || [],
    research: cfg.research || [],
  };
}
