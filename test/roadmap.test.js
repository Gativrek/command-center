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
