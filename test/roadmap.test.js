import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from '../lib/roadmap.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/roadmaps/${name}.md`, import.meta.url), 'utf8');
const summary = (phases) => phases.map((p) => `${p.title} | ${p.group ?? '-'} | ${p.status}`);

test('majula: CLOSED headings, no checkboxes, no group', () => {
  const phases = parse(fixture('majula'));
  assert.equal(phases.length, 8);
  assert.deepEqual(phases.map((p) => p.title.split(' — ')[0]), [0, 1, 2, 3, 4, 5, 6, 7].map((n) => `Phase ${n}`));
  assert.equal(phases[0].title, 'Phase 0 — Decisions');
  assert.equal(phases[0].key, 'phase 0 — decisions');
  assert.equal(phases[0].closedAt, '2026-09-21');
  assert.equal(phases[5].closedAt, '2026-10-14');
  for (const p of phases) {
    assert.equal(p.status, 'done');
    assert.equal(p.items.length, 0);
    assert.equal(p.group, null, 'the level-1 title is never a group');
  }
  assert.ok(!phases.some((p) => /Standing work|Gate register/.test(p.title)));
});

test('momenta: v1.0 group, Phases 0-9, Post-v1 not a phase', () => {
  const phases = parse(fixture('momenta-excitantia-et-aura'));
  assert.equal(phases.length, 10);
  assert.ok(phases.every((p) => p.group === 'v1.0: "Plays my library"'));
  assert.equal(phases[7].title, 'Phase 7: Customization');
  const status = Object.fromEntries(phases.map((p) => [p.title.split(':')[0], p.status]));
  assert.equal(status['Phase 2'], 'active');
  assert.equal(status['Phase 4'], 'active');
  for (const n of [0, 1, 3, 5, 6, 7, 8, 9]) assert.equal(status[`Phase ${n}`], 'done', `Phase ${n}`);
  assert.equal(phases[2].items.length, 9);
  assert.equal(phases[2].items.filter((i) => !i.checked).length, 1);
  assert.ok(phases[0].items.every((i) => !i.text.endsWith('\r')), 'CRLF stripped');
  assert.ok(!phases.some((p) => /Post-v1/.test(p.title)));
});

test('projeto-veiculos: Phases 0-8, all done', () => {
  const phases = parse(fixture('projeto-veiculos'));
  assert.deepEqual(phases.map((p) => p.title.split(' — ')[0]), [0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Phase ${n}`));
  assert.ok(phases.every((p) => p.status === 'done' && p.group === null));
  assert.equal(phases.reduce((n, p) => n + p.items.length, 0), 50);
});

test('items at any indent, fences ignored, statuses, line numbers', () => {
  const text = [
    '# Title',
    '## Group A',
    '### One',
    '- [x] first',
    '  * [ ] nested',
    '```',
    '- [x] in a fence',
    '## Not a heading in a fence',
    '```',
    '### Two — done 2027-01-02 —',
    '### Three',
    '+ [ ] later',
    'Plain text',
  ].join('\n');
  const phases = parse(text);
  assert.deepEqual(summary(phases), ['One | Group A | active', 'Two | Group A | done', 'Three | Group A | pending']);
  assert.deepEqual(phases[0].items, [{ text: 'first', checked: true, line: 4 }, { text: 'nested', checked: false, line: 5 }]);
  assert.equal(phases[1].closedAt, '2027-01-02');
});

test('a phase heading above another is not its group', () => {
  const phases = parse('## Outer\n- [x] a\n### Inner\n- [ ] b\n');
  assert.deepEqual(summary(phases), ['Outer | - | done', 'Inner | - | pending']);
});

/* ── Tick history (SPECS 7.2, 12) ───────────────────────────────────────── */

import { makeRepo, tempDir } from './helpers/repo.js';
import { readTickHistory, datePhases, similarity, parseHistoryLog, trackTicks } from '../lib/roadmap.js';
import { join } from 'node:path';

const doc = (...lines) => `# Roadmap\n${lines.join('\n')}\n`;

async function history(t, steps, { file = 'ROADMAP.md', finalFile } = {}) {
  const repo = await makeRepo(join(await tempDir(t), 'r'));
  for (const [date, text, opts = {}] of steps) {
    if (opts.rename) repo.git(['mv', opts.rename[0], opts.rename[1]]);
    await repo.commit(date, { file: opts.file ?? file, text });
  }
  const h = await readTickHistory(repo.dir, finalFile ?? file);
  return { repo, ...h };
}
const datesOf = (text, known) => datePhases(parse(text), known).flatMap((p) => p.items.map((i) => `${i.text}=${i.date}`));

test('similarity is the common prefix over the shorter text', () => {
  assert.equal(similarity('Write the parser', 'write  the parser (verified)'), 1);
  assert.equal(similarity('abcdef', 'abcxyz'), 0.5);
});

test('plain tick, tick with an appended note, several ticks in one commit', async (t) => {
  const v1 = doc('## P', '- [ ] one', '- [ ] two', '- [ ] three');
  const v2 = doc('## P', '- [x] one', '- [ ] two', '- [ ] three');
  const v3 = doc('## P', '- [x] one', '- [x] two (checked on device: ok)', '- [x] three');
  const { known } = await history(t, [['2026-01-01', v1], ['2026-01-05', v2], ['2026-01-09', v3]]);
  assert.deepEqual(datesOf(v3, known), ['one=2026-01-05', 'two (checked on device: ok)=2026-01-09', 'three=2026-01-09']);
  const [p] = datePhases(parse(v3), known);
  assert.deepEqual([p.status, p.start, p.end, p.undated], ['done', '2026-01-05', '2026-01-09', false]);
});

test('untick clears the date; a later re-tick sets a new one', async (t) => {
  const a = doc('## P', '- [ ] one', '- [ ] two');
  const b = doc('## P', '- [x] one', '- [ ] two');
  const c = doc('## P', '- [ ] one', '- [ ] two');
  const { known } = await history(t, [['2026-01-01', a], ['2026-01-02', b], ['2026-01-03', c]]);
  assert.deepEqual(datesOf(b, known), ['one=null', 'two=null'], 'unticked in git, ticked only in the working file');
  const [p] = datePhases(parse(b), known);
  assert.deepEqual([p.status, p.undated], ['active', true]);
});

test('an item added already done counts as a tick that day; text edits keep the date', async (t) => {
  const a = doc('## P', '- [ ] one');
  const b = doc('## P', '- [ ] one', '- [x] two, done before it was written down');
  const c = doc('## P', '- [ ] one', '- [x] two, done before it was written down, reworded');
  const { known } = await history(t, [['2026-02-01', a], ['2026-02-03', b], ['2026-02-07', c]]);
  assert.deepEqual(datesOf(c, known), ['one=null', 'two, done before it was written down, reworded=2026-02-03']);
});

test('look-alike items keep their own dates', async (t) => {
  const a = doc('## P', '- [ ] **Bold lead.** first thing', '- [ ] **Bold lead.** second thing');
  const b = doc('## P', '- [ ] **Bold lead.** first thing', '- [x] **Bold lead.** second thing');
  const c = doc('## P', '- [x] **Bold lead.** first thing', '- [x] **Bold lead.** second thing');
  const { known } = await history(t, [['2026-03-01', a], ['2026-03-02', b], ['2026-03-05', c]]);
  assert.deepEqual(datesOf(c, known), ['**Bold lead.** first thing=2026-03-05', '**Bold lead.** second thing=2026-03-02']);
});

test('history follows a rename', async (t) => {
  const a = doc('## P', '- [ ] one');
  const b = doc('## P', '- [x] one');
  const { known } = await history(t, [
    ['2026-04-01', a, { file: 'PLAN.md' }],
    ['2026-04-02', b, { file: 'PLAN.md' }],
    ['2026-04-03', b, { rename: ['PLAN.md', 'ROADMAP.md'] }],
  ]);
  assert.deepEqual(datesOf(b, known), ['one=2026-04-02']);
});

test('a roadmap that left git keeps its past ticks; later ticks are undated', async (t) => {
  const a = doc('## A', '- [ ] one', '## B', '- [ ] two');
  const b = doc('## A', '- [x] one', '## B', '- [ ] two');
  const { repo } = await history(t, [['2026-05-01', a], ['2026-05-02', b]]);
  repo.git(['rm', '-q', '--cached', 'ROADMAP.md']);
  await repo.commit('2026-05-03', { file: '.gitignore', text: 'ROADMAP.md\n' });
  const { known } = await readTickHistory(repo.dir, 'ROADMAP.md');
  const now = doc('## A', '- [x] one', '## B', '- [x] two');
  const phases = datePhases(parse(now), known);
  assert.deepEqual(phases.map((p) => [p.title, p.start, p.end, p.undated]), [['A', '2026-05-02', '2026-05-02', false], ['B', null, null, true]]);
});

test('no history: not a repo, or a file git never saw', async (t) => {
  const dir = await tempDir(t);
  assert.equal((await readTickHistory(dir, 'ROADMAP.md')).known, null);
  const { known } = await history(t, [['2026-06-01', 'x', { file: 'other.md' }]]);
  assert.equal(known, null);
  const phases = datePhases(parse(doc('## P', '- [x] one')), null);
  assert.deepEqual([phases[0].start, phases[0].undated], [null, false], '"no history", not "undated"');
});

test('closed-marker phases end at their closed date', () => {
  const [p] = datePhases(parse('## Phase 0 — CLOSED 2026-09-21\n- plain bullet\n'), []);
  assert.deepEqual([p.status, p.start, p.end], ['done', null, '2026-09-21']);
});

test('the cache answers without git', async () => {
  let calls = 0;
  const runGit = async (dir, args) => { calls += 1; return args[0] === 'rev-parse' ? 'abc1234' : null; };
  const r = await readTickHistory('C:/x', 'ROADMAP.md', { cache: { 'C:/x::ROADMAP.md::abc1234': [{ text: 'one', date: '2026-01-01' }] }, runGit });
  assert.deepEqual([r.hit, r.known.length, calls], [true, 1, 1]);
});

test('parseHistoryLog reads the git format and returns oldest first', () => {
  const out = '\x1ebbbbbbb\x1f2026-01-02\n\ndiff\n--- a/R\n+++ b/R\n@@ -2 +2 @@\n-- [ ] one\n+- [x] one\n\x1eaaaaaaa\x1f2026-01-01\n\n@@\n+- [ ] one';
  const commits = parseHistoryLog(out);
  assert.deepEqual(commits.map((c) => c.date), ['2026-01-01', '2026-01-02']);
  assert.deepEqual(trackTicks(commits), [{ text: 'one', date: '2026-01-02' }]);
});

test('loadRoadmap: dated phases, a cache entry per HEAD, and plain errors', async (t) => {
  const { loadRoadmap } = await import('../lib/roadmap.js');
  const { writeFile } = await import('node:fs/promises');
  const a = doc('## P', '- [ ] one');
  const b = doc('## P', '- [x] one');
  const { repo } = await history(t, [['2026-07-01', a], ['2026-07-02', b]]);
  const first = await loadRoadmap(repo.dir, 'ROADMAP.md', { cache: { [`${repo.dir}::ROADMAP.md::old`]: [], 'other::x.md::1': [] } });
  assert.deepEqual([first.history, first.phases[0].start, first.phases[0].end], ['git', '2026-07-02', '2026-07-02']);
  assert.deepEqual(Object.keys(first.cache).length, 2, 'old HEAD entry dropped, other roadmaps kept');
  const again = await loadRoadmap(repo.dir, 'ROADMAP.md', { cache: first.cache, runGit: async (d, args) => (args[0] === 'rev-parse' ? repo.git(['rev-parse', 'HEAD']) : assert.fail('log called')) });
  assert.equal(again.phases[0].end, '2026-07-02');
  assert.match((await loadRoadmap(repo.dir, 'GONE.md')).error, /not found/);
  assert.equal((await loadRoadmap(repo.dir, null)).phases, null);
  await writeFile(join(repo.dir, 'PLAIN.md'), doc('## Q', '- [x] two'));
  const plain = await loadRoadmap(repo.dir, 'PLAIN.md');
  assert.deepEqual([plain.history, plain.phases[0].undated], [null, false]);
});
