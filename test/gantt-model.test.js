import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRange, layout, milestoneState, sortMilestones, addDays, PRESETS,
} from '../public/components/gantt-model.js';

const TODAY = '2026-12-03';   // a Thursday
const m = (id, end, start = null, extra = {}) => ({ id, title: id, start, end, done: false, ...extra });
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('presets span 30, 91 and 182 days with today one third in', () => {
  for (const [name, days] of Object.entries(PRESETS)) {
    const r = computeRange(name, TODAY);
    assert.equal(r.days, days);
    assert.equal(r.start, addDays(TODAY, -Math.round(days / 3)));
    const L = layout({ today: TODAY, preset: name, width: 1200, labelWidth: 200 });
    const third = 200 + 1000 / 3;
    assert.ok(Math.abs(L.today.x - third) < L.pxPerDay, `${name}: today near one third`);
  }
});

test('All spans every date shown plus 7 days each side', () => {
  const r = computeRange('All', TODAY, { milestones: [m('a', '2027-02-01', '2026-11-20')], deadline: '2027-03-01' });
  assert.equal(r.start, '2026-11-13');
  assert.equal(addDays(r.start, r.days - 1), '2027-03-08');
  const empty = computeRange('All', TODAY);
  assert.equal(empty.start, '2026-11-26');
  assert.equal(empty.days, 15);
});

test('states: done, overdue, upcoming', () => {
  assert.equal(milestoneState(m('a', '2026-12-02'), TODAY), 'overdue');
  assert.equal(milestoneState(m('a', '2026-12-03'), TODAY), 'upcoming', 'due today is not overdue');
  assert.equal(milestoneState(m('a', '2026-11-01', null, { done: true }), TODAY), 'done');
});

test('rows sort by end, then start, then title', () => {
  const sorted = sortMilestones([m('c', '2026-12-20'), m('b', '2026-12-10', '2026-12-05'), m('a', '2026-12-10', '2026-12-01')]);
  assert.deepEqual(sorted.map((x) => x.id), ['a', 'b', 'c']);
});

test('bars cover whole days; diamonds sit mid-day', () => {
  const L = layout({ today: TODAY, preset: '1M', width: 1200, labelWidth: 200,
    milestones: [m('bar', '2026-12-05', '2026-12-04'), m('dot', '2026-12-10')] });
  const bar = L.rows.find((r) => r.id === 'bar');
  near(bar.x2 - bar.x1, 2 * L.pxPerDay);
  const dot = L.rows.find((r) => r.id === 'dot');
  assert.equal(dot.kind, 'diamond');
  near(dot.cx, 200 + (10 + 7 + 0.5) * L.pxPerDay);   // 1M starts 10 days before today
});

test('bars past an edge are clipped; milestones fully outside get an edge arrow', () => {
  const L = layout({ today: TODAY, preset: '1M', width: 1200, labelWidth: 200, milestones: [
    m('left-clip', '2026-11-28', '2026-11-01'),
    m('right-clip', '2027-03-01', '2026-12-20'),
    m('gone-left', '2026-10-10', '2026-10-01'),
    m('gone-right', '2027-06-01'),
  ] });
  const row = (id) => L.rows.find((r) => r.id === id);
  assert.equal(row('left-clip').clipLeft, true);
  assert.equal(row('left-clip').x1, L.plotLeft);
  assert.equal(row('right-clip').clipRight, true);
  assert.equal(row('right-clip').x2, L.plotRight);
  assert.equal(row('gone-left').outside, 'left');
  assert.equal(row('gone-right').outside, 'right');
});

test('a deadline outside the range becomes an edge marker with its date', () => {
  const inRange = layout({ today: TODAY, preset: '3M', width: 1200, deadline: '2027-01-15' });
  assert.equal(inRange.deadline.edge, null);
  const later = layout({ today: TODAY, preset: '1M', width: 1200, deadline: '2027-01-15' });
  assert.deepEqual([later.deadline.edge, later.deadline.x, later.deadline.date], ['right', later.plotRight, '2027-01-15']);
  const earlier = layout({ today: TODAY, preset: '1M', width: 1200, deadline: '2026-10-01' });
  assert.equal(earlier.deadline.edge, 'left');
});

test('week lines fall on Mondays and months label the 1st', () => {
  const L = layout({ today: TODAY, preset: '3M', width: 1110, labelWidth: 200 });
  // 3M starts 2026-11-03 (a Tuesday): the first Monday is 2026-11-09, 6 days in.
  near(L.weeks[0], 200 + 6 * L.pxPerDay);
  assert.deepEqual(L.months.map((x) => x.label), ['Nov', 'Dec', 'Jan 2027', 'Feb']);
  near(L.months[1].x, 200 + 28 * L.pxPerDay);   // Dec 1
});

/* ── Roadmap phases ─────────────────────────────────────────────────────── */

import { phaseShape } from '../public/components/gantt-model.js';

const ph = (title, status, extra = {}) => ({ title, status, group: null, closedAt: null, start: null, end: null, items: [], ...extra });

test('phase shapes: done bar, closed diamond, active open bar, pending label, tags', () => {
  assert.deepEqual(phaseShape(ph('A', 'done', { start: '2026-11-01', end: '2026-11-05' }), TODAY, 'git'),
    { kind: 'bar', start: '2026-11-01', end: '2026-11-05', state: 'done', tag: null });
  assert.equal(phaseShape(ph('B', 'done', { closedAt: '2026-09-21', end: '2026-09-21' }), TODAY, 'git').kind, 'diamond');
  assert.deepEqual(phaseShape(ph('C', 'done', { closedAt: '2026-09-21', start: '2026-09-10', end: '2026-09-21' }), TODAY, 'git').kind, 'bar', 'closed with ticks spans them');
  assert.deepEqual(phaseShape(ph('D', 'active', { start: '2026-11-17' }), TODAY, 'git'),
    { kind: 'bar', start: '2026-11-17', end: TODAY, openRight: true, state: 'active', tag: null });
  assert.deepEqual(phaseShape(ph('E', 'pending'), TODAY, 'git'), { kind: 'label', state: 'pending', tag: null });
  assert.equal(phaseShape(ph('F', 'done', { undated: true }), TODAY, 'git').tag, 'undated');
  assert.equal(phaseShape(ph('G', 'active'), TODAY, null).tag, 'no history');
  assert.equal(phaseShape(ph('H', 'done', { closedAt: '2026-09-21', end: '2026-09-21' }), TODAY, null).kind, 'diamond', 'closed dates need no git');
});

test('phases come first in file order, then milestones; All includes phase dates', () => {
  const phases = [ph('Phase 0', 'done', { start: '2026-09-16', end: '2026-09-16' }), ph('Phase 1', 'pending')];
  const L = layout({ today: TODAY, preset: 'All', width: 1200, phases, history: 'git', milestones: [m('ms', '2026-12-10')] });
  assert.deepEqual(L.rows.map((r) => r.title), ['Phase 0', 'Phase 1', 'ms']);
  assert.equal(L.phaseCount, 2);
  assert.equal(L.range.start, '2026-09-09');
  assert.equal(L.rows[1].kind, 'label');
  assert.ok(L.rows[2].y > L.rows[1].y);
  const three = layout({ today: TODAY, preset: '3M', width: 1200, phases, history: 'git' });
  assert.equal(three.rows[0].outside, 'left', 'an old phase keeps its row with an edge arrow');
});

test('overview range starts 14 days before today for every preset', async () => {
  const { overviewRange } = await import('../public/components/gantt-model.js');
  for (const [name, days] of Object.entries(PRESETS)) assert.deepEqual(overviewRange(name, TODAY), { start: '2026-11-19', days });
  assert.equal(overviewRange('bogus', TODAY).days, 91);
});
