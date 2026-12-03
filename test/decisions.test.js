import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDecide, applyUndo, DecisionError, localToday } from '../lib/decisions.js';

const ROOT = 'C:/Data/Claude';
const state = { undeclared: [{ root: ROOT, dir: 'toy' }] };

test('decide records quiet or local for a project waiting on a decision', () => {
  const cfg = { repos: [{ root: ROOT, dir: 'other', visibility: 'public' }] };
  const next = applyDecide(cfg, state, { root: ROOT, dir: 'toy', decision: 'local' }, '2026-12-03');
  assert.deepEqual(next.repos.at(-1), { root: ROOT, dir: 'toy', name: 'toy', visibility: 'local', decidedAt: '2026-12-03' });
  assert.equal(cfg.repos.length, 1, 'input config is not mutated');
});

test('decide creates repos[] when config has none', () => {
  const next = applyDecide({}, state, { root: ROOT, dir: 'toy', decision: 'quiet' }, '2026-12-03');
  assert.equal(next.repos.length, 1);
});

test('decide refuses unknown decisions, bad args and projects not waiting', () => {
  assert.throws(() => applyDecide({}, state, { root: ROOT, dir: 'toy', decision: 'public' }), DecisionError);
  assert.throws(() => applyDecide({}, state, { root: ROOT, dir: 7, decision: 'quiet' }), DecisionError);
  assert.throws(() => applyDecide({}, state, null), DecisionError);
  assert.throws(() => applyDecide({}, state, { root: ROOT, dir: 'declared', decision: 'quiet' }), /isn't waiting/);
});

test('undo removes only a quiet or local entry', () => {
  const cfg = { repos: [
    { root: ROOT, dir: 'toy', visibility: 'public' },
    { root: ROOT, dir: 'toy', visibility: 'quiet' },
  ] };
  const next = applyUndo(cfg, { root: ROOT, dir: 'toy' });
  assert.deepEqual(next.repos, [{ root: ROOT, dir: 'toy', visibility: 'public' }]);
  assert.throws(() => applyUndo(next, { root: ROOT, dir: 'toy' }), /No quiet or local-only/);
});

test('localToday uses the local calendar date', () => {
  assert.equal(localToday(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});
