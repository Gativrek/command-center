// Commit heatmap (SPECS 8.6): commits per day over 53 weeks, All and Public.
//
// Pure aggregation plus one `git log` per repo. Results are cached per repo by
// HEAD sha with counts per day *and author email*, so changing the author
// filter, or a new day starting, never needs git again; only a new commit does.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { git, normPath } from './git.js';
import { isPublished, mapLimit, CONCURRENCY } from './derive.js';
import { addDays, mondayOf, localToday } from './dates.js';

export const WEEKS = 53;
const CACHE_VERSION = 1;

/** First day of the grid: the Monday 52 weeks before this week's Monday. */
export function gridStart(today) {
  return addDays(mondayOf(today), -7 * (WEEKS - 1));
}

/** Every day of the grid, Monday of the first week to Sunday of this week. */
export function gridDays(today) {
  const start = gridStart(today);
  return Array.from({ length: WEEKS * 7 }, (_, i) => addDays(start, i));
}

/**
 * The repos to count: every git repo in buildState (declared, inferred,
 * undeclared and watched) plus extra folders (project folders outside every
 * root), de-duplicated by normPath. `public` follows v1's proof-of-work rule:
 * published and not declared private.
 */
export function heatmapRepos(state, extraFolders = []) {
  const byPath = new Map();
  for (const p of [...(state.repos || []), ...(state.watched || [])]) {
    if (!p.git?.isRepo) continue;
    const key = normPath(p.git.path);
    const isPublic = isPublished(p.git) && p.visibility !== 'private';
    const prev = byPath.get(key);
    if (prev) prev.public = prev.public || isPublic;
    else byPath.set(key, { path: p.git.path, head: p.git.head ?? null, public: isPublic, known: true });
  }
  for (const folder of extraFolders) {
    if (!folder) continue;
    const key = normPath(folder);
    if (byPath.has(key) || !existsSync(join(folder, '.git'))) continue;
    byPath.set(key, { path: folder, head: null, public: false, known: false });
  }
  return [...byPath.entries()].map(([key, r]) => ({ key, ...r }));
}

/** `%as\t%ae` lines → { "YYYY-MM-DD": { email: count } }. Emails lower-cased. */
export function parseLog(out) {
  const days = {};
  for (const line of (out || '').split('\n')) {
    const [date, email = ''] = line.trim().split('\t');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) continue;
    const e = email.trim().toLowerCase();
    const day = (days[date] ||= {});
    day[e] = (day[e] || 0) + 1;
  }
  return days;
}

function dayCount(emailCounts, filter) {
  let n = 0;
  for (const [email, c] of Object.entries(emailCounts)) if (!filter || filter.has(email)) n += c;
  return n;
}

function totalsOf(days, key, today) {
  const upTo = days.filter((d) => d.date <= today);
  const commits = upTo.reduce((n, d) => n + d[key], 0);

  // Streak: consecutive days with commits, ending today, or yesterday if
  // today has none yet (the day isn't over).
  let i = upTo.length - 1;
  if (i >= 0 && upTo[i][key] === 0) i -= 1;
  let streak = 0;
  for (; i >= 0 && upTo[i][key] > 0; i--) streak += 1;

  let busiest = null;
  for (const d of upTo) if (d[key] > 0 && (!busiest || d[key] >= busiest.count)) busiest = { date: d.date, count: d[key] };
  return { commits, streak, busiest };
}

/**
 * Aggregate per-repo day counts into the grid.
 * repos: [{ public, days: { date: { email: n } } }]
 * emails: author filter (empty → no filter).
 * Returns { start, end, today, days: [{ date, all, public, future }], totals: { all, public } }.
 */
export function aggregate(repos, { today, emails = [] }) {
  const filter = emails.length ? new Set(emails.map((e) => e.trim().toLowerCase())) : null;
  const grid = gridDays(today);
  const all = new Map(grid.map((d) => [d, 0]));
  const pub = new Map(grid.map((d) => [d, 0]));
  for (const repo of repos) {
    for (const [date, counts] of Object.entries(repo.days || {})) {
      if (!all.has(date) || date > today) continue;
      const n = dayCount(counts, filter);
      all.set(date, all.get(date) + n);
      if (repo.public) pub.set(date, pub.get(date) + n);
    }
  }
  const days = grid.map((date) => ({ date, all: all.get(date), public: pub.get(date), future: date > today }));
  return {
    start: grid[0],
    end: grid.at(-1),
    today,
    days,
    totals: { all: totalsOf(days, 'all', today), public: totalsOf(days, 'public', today) },
  };
}

/** settings.heatmapAuthorEmails, else `git config --global user.email`, else none. */
export async function resolveAuthorEmails(settingsEmails = [], runGit = git) {
  if (settingsEmails.length) return { emails: settingsEmails, source: 'settings' };
  const global = await runGit('.', ['config', '--global', 'user.email']);
  if (global) return { emails: [global], source: 'git' };
  return { emails: [], source: 'none' };
}

export function emptyCache() {
  return { version: CACHE_VERSION, repos: {} };
}

/**
 * Read every repo (cache first) and aggregate.
 * Returns { heatmap, cache, stats } where cache holds only the repos used now.
 */
export async function buildHeatmap({ state, extraFolders = [], today = localToday(), emails = [], cache, runGit = git }) {
  const prev = cache?.version === CACHE_VERSION ? cache.repos : {};
  const since = gridStart(today);
  const repos = heatmapRepos(state, extraFolders);
  const stats = { repos: repos.length, cached: 0, read: 0, failed: 0, failedPaths: [] };
  const nextCache = emptyCache();

  const perRepo = await mapLimit(repos, CONCURRENCY, async (r) => {
    const head = r.head ?? (await runGit(r.path, ['rev-parse', 'HEAD']));
    if (!head) return { public: r.public, days: {} };   // empty repo or unreadable

    const hit = prev[r.key];
    // A cached read covers us if HEAD hasn't moved and it started on or before our start.
    if (hit && hit.head === head && hit.since <= since) {
      stats.cached += 1;
      nextCache.repos[r.key] = hit;
      return { public: r.public, days: hit.days };
    }
    // A bare date means that date at the current time of day to git; pin midnight.
    const out = await runGit(r.path, ['log', '--no-merges', `--since=${since} 00:00:00`, '--format=%as%x09%ae']);
    if (out === null) {
      stats.failed += 1;
      stats.failedPaths.push(r.path);
      return { public: r.public, days: {} };
    }
    stats.read += 1;
    const days = parseLog(out);
    nextCache.repos[r.key] = { head, since, days };
    return { public: r.public, days };
  });

  return { heatmap: aggregate(perRepo, { today, emails }), cache: nextCache, stats };
}
