import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  gridStart, gridDays, parseLog, aggregate, heatmapRepos, buildHeatmap, resolveAuthorEmails, WEEKS,
} from '../lib/heatmap.js';
import { buildState } from '../lib/derive.js';
import { addDays } from '../lib/dates.js';
import { tempDir, makeRepo } from './helpers/repo.js';

// 2026-12-03 is a Thursday.
const TODAY = '2026-12-03';

test('grid runs from the Monday 52 weeks back to this Sunday', () => {
  assert.equal(gridStart(TODAY), '2025-12-01');          // a Monday
  assert.equal(gridStart('2026-11-30'), '2025-12-01');   // same week, from its Monday
  assert.equal(gridStart('2026-12-06'), '2025-12-01');   // same week, from its Sunday
  const days = gridDays(TODAY);
  assert.equal(days.length, WEEKS * 7);
  assert.equal(days[0], '2025-12-01');
  assert.equal(days.at(-1), '2026-12-06');               // the Sunday of this week
});

test('parseLog counts per day and lower-cased email, skipping junk', () => {
  const days = parseLog('2026-12-01\tMe@Example.com\n2026-12-01\tme@example.com\n2026-12-02\tother@x.y\n\nnot a line\n');
  assert.deepEqual(days, { '2026-12-01': { 'me@example.com': 2 }, '2026-12-02': { 'other@x.y': 1 } });
});

const repoA = { public: true, days: { '2026-12-03': { 'me@x': 2 }, '2026-12-02': { 'me@x': 1, 'bot@x': 5 } } };
const repoB = { public: false, days: { '2026-12-01': { 'me@x': 4 }, '2026-12-02': { 'me@x': 1 } } };

test('aggregate splits All and Public and applies the author filter', () => {
  const h = aggregate([repoA, repoB], { today: TODAY, emails: ['ME@x'] });
  const day = (d) => h.days.find((x) => x.date === d);
  assert.deepEqual([day('2026-12-01').all, day('2026-12-01').public], [4, 0]);
  assert.deepEqual([day('2026-12-02').all, day('2026-12-02').public], [2, 1]);
  assert.deepEqual([day('2026-12-03').all, day('2026-12-03').public], [2, 2]);
  assert.equal(h.totals.all.commits, 8);
  assert.equal(h.totals.public.commits, 3);
  assert.deepEqual(h.totals.all.busiest, { date: '2026-12-01', count: 4 });
});

test('no author filter counts every email', () => {
  const h = aggregate([repoA], { today: TODAY });
  assert.equal(h.totals.all.commits, 8);
});

test('days outside the grid and after today are ignored; future cells are marked', () => {
  const r = { public: true, days: { '2025-11-30': { a: 9 }, '2026-12-05': { a: 9 }, '2026-12-03': { a: 1 } } };
  const h = aggregate([r], { today: TODAY });
  assert.equal(h.totals.all.commits, 1);
  assert.equal(h.days.find((d) => d.date === '2026-12-05').future, true);
  assert.equal(h.days.find((d) => d.date === TODAY).future, false);
});

test('streak ends today, or yesterday when today has nothing yet', () => {
  const mk = (dates) => [{ public: true, days: Object.fromEntries(dates.map((d) => [d, { a: 1 }])) }];
  assert.equal(aggregate(mk(['2026-12-01', '2026-12-02', '2026-12-03']), { today: TODAY }).totals.all.streak, 3);
  assert.equal(aggregate(mk(['2026-12-01', '2026-12-02']), { today: TODAY }).totals.all.streak, 2);
  assert.equal(aggregate(mk(['2026-11-30', '2026-12-01']), { today: TODAY }).totals.all.streak, 0);
  assert.equal(aggregate([], { today: TODAY }).totals.all.busiest, null);
});

test('heatmapRepos: git repos only, de-duplicated, public by the proof-of-work rule', () => {
  const g = (path, extra = {}) => ({ isRepo: true, path, head: 'abc1234', remoteUrl: null, ...extra });
  const state = {
    repos: [
      { git: g('C:/R/pub', { remoteUrl: 'u' }), visibility: 'public' },
      { git: g('C:/R/priv', { remoteUrl: 'u' }), visibility: 'private' },
      { git: g('C:/R/local') },
      { git: { isRepo: false, path: 'C:/R/plain' } },
    ],
    watched: [
      { git: g('C:/W/published', { remoteUrl: 'u' }) },
      { git: g('c:\\r\\PUB', { remoteUrl: 'u' }) },          // same repo as C:/R/pub on Windows
    ],
  };
  const repos = heatmapRepos(state);
  const pub = Object.fromEntries(repos.map((r) => [r.path, r.public]));
  if (process.platform === 'win32') assert.equal(repos.length, 4);
  assert.equal(pub['C:/R/pub'], true);
  assert.equal(pub['C:/R/priv'], false);
  assert.equal(pub['C:/R/local'], false);
  assert.equal(pub['C:/W/published'], true);
  assert.equal(pub['C:/R/plain'], undefined);
});

test('resolveAuthorEmails: settings, then global git email, then none', async () => {
  assert.deepEqual(await resolveAuthorEmails(['a@b'], async () => 'g@h'), { emails: ['a@b'], source: 'settings' });
  assert.deepEqual(await resolveAuthorEmails([], async () => 'g@h'), { emails: ['g@h'], source: 'git' });
  assert.deepEqual(await resolveAuthorEmails([], async () => null), { emails: [], source: 'none' });
});

test('buildHeatmap on synthetic repos: counts, public filter, cache, extra folders', async (t) => {
  const base = await tempDir(t, 'cc-heat-');
  const root = join(base, 'root');
  const pub = await makeRepo(join(root, 'pub'));
  pub.addRemote();
  await pub.commit('2025-11-20');                     // before the grid: not counted
  await pub.commit('2026-12-03');
  await pub.commit('2026-12-03', { email: 'bot@example.com' });
  const priv = await makeRepo(join(root, 'priv'));
  await priv.commit('2026-12-02');
  await priv.commit('2026-12-03');
  const outside = await makeRepo(join(base, 'paper'));  // a project folder outside every root
  await outside.commit('2026-12-01');
  await makeRepo(join(root, 'empty'));                // no commits: no head, counts nothing

  const cfg = {
    roots: [{ path: root, mode: 'track', label: 'T' }],
    repos: [{ root, dir: 'priv', name: 'priv', visibility: 'private' }],
  };
  const state = await buildState(cfg);
  const args = { state, today: TODAY, emails: ['me@example.com'], extraFolders: [join(base, 'paper')] };

  const first = await buildHeatmap({ ...args, cache: null });
  const day = (h, d) => h.days.find((x) => x.date === d);
  assert.deepEqual([day(first.heatmap, TODAY).all, day(first.heatmap, TODAY).public], [2, 1]);
  assert.equal(day(first.heatmap, '2026-12-01').all, 1, 'extra folder counted');
  assert.equal(first.heatmap.totals.all.commits, 4);
  assert.equal(first.heatmap.totals.all.streak, 3);
  assert.equal(first.stats.read, 3);

  // Same HEADs: all from cache, no git log. A different filter needs no git either.
  const second = await buildHeatmap({ ...args, emails: [], cache: first.cache });
  assert.equal(second.stats.read, 0);
  assert.equal(second.stats.cached, 3);
  assert.equal(day(second.heatmap, TODAY).all, 3, 'bot commit counted without a filter');

  // A new commit moves HEAD: only that repo is read again.
  await priv.commit(TODAY);
  const state2 = await buildState(cfg);
  const third = await buildHeatmap({ ...args, state: state2, cache: second.cache });
  assert.equal(third.stats.read, 1);
  assert.equal(day(third.heatmap, TODAY).all, 3);
  assert.equal(day(third.heatmap, TODAY).public, 1);
});

test('a cache read from a later start is not reused for an earlier one', async (t) => {
  const base = await tempDir(t, 'cc-heat-');
  const r = await makeRepo(join(base, 'root', 'r'));
  await r.commit('2026-01-10');
  const cfg = { roots: [{ path: join(base, 'root'), mode: 'track' }] };
  const state = await buildState(cfg);
  const later = await buildHeatmap({ state, today: TODAY, cache: null });
  const earlier = await buildHeatmap({ state, today: addDays(TODAY, -60), cache: later.cache });
  assert.equal(earlier.stats.read, 1);
});

test('a repo whose git log fails is counted as failed, with its path', async (t) => {
  const base = await tempDir(t, 'cc-heat-');
  const r = await makeRepo(join(base, 'root', 'r'));
  await r.commit('2026-12-01');
  const state = await buildState({ roots: [{ path: join(base, 'root'), mode: 'track' }] });
  const runGit = async (_path, args) => (args[0] === 'log' ? null : 'abc123');
  const { stats, heatmap } = await buildHeatmap({ state, today: TODAY, cache: null, runGit });
  assert.equal(stats.failed, 1);
  assert.equal(stats.failedPaths.length, 1);
  assert.match(stats.failedPaths[0].replace(/\\/g, '/'), /root\/r$/);
  assert.equal(heatmap.totals.all.commits, 0);
});
