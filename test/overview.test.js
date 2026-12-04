import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nextSteps, nextRoadmapItem, packLanes, timelineLanes, workloadWeeks, workloadLevel, calendarMonth, CALENDAR_ROWS,
} from '../lib/overview.js';

const TODAY = '2026-12-03';   // a Thursday
let n = 0;
const ms = (end, start = null, extra = {}) => ({ id: `m-${(n++).toString(16).padStart(4, '0')}`, title: `ms ${end}`, start, end, done: false, doneAt: null, note: '', ...extra });
const proj = (id, extra = {}) => ({ id, name: id, folder: null, deadline: null, roadmap: null, notes: '', archived: false, milestones: [], ...extra });
const phase = (title, status, items) => ({ title, status, items: items.map(([text, checked]) => ({ text, checked })) });

test('nextRoadmapItem: first unchecked item of the first phase not done', () => {
  const phases = [phase('P0', 'done', [['a', true]]), phase('P1', 'active', [['b', true], ['c', false], ['d', false]]), phase('P2', 'pending', [['e', false]])];
  assert.deepEqual(nextRoadmapItem(phases), { phase: 'P1', text: 'c', checked: 1, total: 3 });
  assert.equal(nextRoadmapItem([phase('P0', 'done', [])]), null);
  assert.equal(nextRoadmapItem(null), null);
});

test('next steps: overdue oldest first, then nearest date, then undated by latest commit', () => {
  const projects = [
    proj('later', { milestones: [ms('2026-12-20')] }),
    proj('undated-old', { roadmap: 'R' }),
    proj('deadline-overdue', { deadline: '2026-11-01' }),
    proj('soon', { deadline: '2026-12-05', milestones: [ms('2027-01-10')] }),
    proj('ms-overdue', { milestones: [ms('2026-12-01'), ms('2026-12-30')] }),
    proj('undated-new', { roadmap: 'R' }),
    proj('idle'),
    proj('all-done', { milestones: [ms('2026-11-01', null, { done: true })] }),
    proj('archived', { archived: true, deadline: '2026-01-01' }),
  ];
  const roadmaps = { 'undated-old': [phase('P', 'active', [['x', false]])], 'undated-new': [phase('P', 'active', [['y', false]])] };
  const lastCommit = { 'undated-old': '2026-10-01T10:00:00+00:00', 'undated-new': '2026-11-30T10:00:00+00:00' };
  const { cards, nothing } = nextSteps(projects, { roadmaps, lastCommit, today: TODAY });
  assert.deepEqual(cards.map((c) => c.id), ['deadline-overdue', 'ms-overdue', 'soon', 'later', 'undated-new', 'undated-old']);
  assert.deepEqual(nothing.map((x) => x.id), ['idle', 'all-done']);
  const overdue = cards.find((c) => c.id === 'ms-overdue');
  assert.deepEqual([overdue.overdueSince, overdue.nextDate, overdue.milestone.end, overdue.milestone.state], ['2026-12-01', '2026-12-30', '2026-12-01', 'overdue']);
  assert.equal(cards.find((c) => c.id === 'soon').milestone.end, '2027-01-10', 'next milestone, not the deadline');
  assert.equal(cards.find((c) => c.id === 'undated-new').roadmapItem.text, 'y');
});

test('packLanes: overlaps split, touching days split, gaps share', () => {
  const rows = packLanes([
    { start: '2026-12-01', end: '2026-12-05' },
    { start: '2026-12-05', end: '2026-12-07' },   // shares Dec 5
    { start: '2026-12-06', end: '2026-12-06' },
    { start: '2026-12-08', end: '2026-12-08' },
  ]);
  assert.deepEqual(rows.map((r) => r.map((x) => x.start)), [['2026-12-01', '2026-12-06', '2026-12-08'], ['2026-12-05']]);
});

test('timeline lanes: undone plus recently done; deadline-only lanes; archived left out', () => {
  const lanes = timelineLanes([
    proj('a', { milestones: [ms('2026-12-10', '2026-12-01'), ms('2026-12-05'), ms('2026-11-25', null, { done: true }), ms('2026-11-01', null, { done: true })] }),
    proj('b', { deadline: '2027-01-15' }),
    proj('c'),
    proj('d', { archived: true, milestones: [ms('2026-12-10')] }),
  ], TODAY);
  assert.deepEqual(lanes.map((l) => l.id), ['a', 'b']);
  const a = lanes[0];
  assert.equal(a.rows.length, 2, 'the diamond on Dec 5 overlaps the Dec 1-10 bar');
  assert.deepEqual(a.rows.flat().map((i) => `${i.kind}:${i.state}:${i.end}`).sort(), ['bar:upcoming:2026-12-10', 'diamond:done:2026-11-25', 'diamond:upcoming:2026-12-05']);
  assert.deepEqual([lanes[1].deadline, lanes[1].rows.length], ['2027-01-15', 0]);
});

test('workload: ISO weeks, spans, end-only, deadlines, done ignored, warning level', () => {
  const projects = [
    proj('a', { milestones: [ms('2026-12-08', '2026-11-27'), ms('2026-12-06'), ms('2026-12-07', null, { done: true })] }),
    proj('b', { deadline: '2026-12-07', milestones: [ms('2026-12-13')] }),
    proj('c', { archived: true, milestones: [ms('2026-12-08')] }),
  ];
  const weeks = workloadWeeks(projects, { start: '2026-11-26', end: '2026-12-14', warn: 3 });
  assert.deepEqual(weeks.map((w) => w.monday), ['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'], 'edge weeks count whole');
  assert.deepEqual(weeks.map((w) => w.count), [1, 2, 3, 0]);
  assert.deepEqual(weeks.map((w) => w.level), [1, 2, 'warn', 0]);
  assert.deepEqual(weeks[1].items.map((i) => i.title), ['ms 2026-12-08', 'ms 2026-12-06'], 'Sunday Dec 6 is in the Nov 30 week');
  assert.deepEqual(weeks[2].items.map((i) => `${i.project}:${i.kind}`), ['a:milestone', 'b:milestone', 'b:deadline']);
  assert.deepEqual([workloadLevel(4, 5), workloadLevel(5, 5), workloadLevel(2, 2)], [2, 'warn', 'warn']);
});

test('calendar: Monday weeks, bars split at week ends, overflow into +N more', () => {
  const crowd = Array.from({ length: CALENDAR_ROWS + 2 }, (_, i) => ms('2026-12-16', null, { title: `crowd ${i}` }));
  const cal = calendarMonth([
    proj('a', { milestones: [ms('2026-12-09', '2026-12-04', { title: 'Span' }), ...crowd] }),
    proj('b', { deadline: '2026-12-31' }),
  ], '2026-12', TODAY);
  assert.equal(cal.weeks.length, 5);
  assert.equal(cal.weeks[0].days[0].date, '2026-11-30');
  assert.equal(cal.weeks[0].days[0].inMonth, false);
  assert.equal(cal.weeks[4].days[6].date, '2027-01-03');
  const [w1, w2] = cal.weeks;
  const s1 = w1.rows.flat().find((s) => s.label === 'a · Span');
  const s2 = w2.rows.flat().find((s) => s.label === 'a · Span');
  assert.deepEqual([s1.col1, s1.col2, s1.continuesLeft, s1.continuesRight], [4, 6, false, true]);
  assert.deepEqual([s2.col1, s2.col2, s2.continuesLeft, s2.continuesRight], [0, 2, true, false]);
  const w3 = cal.weeks[2];
  assert.equal(w3.rows.length, CALENDAR_ROWS);
  assert.equal(w3.more['2026-12-16'].length, 2);
  const deadline = cal.weeks[4].rows.flat().find((s) => s.state === 'deadline');
  assert.deepEqual([deadline.label, deadline.kind, deadline.milestoneId], ['b · Deadline', 'chip', null]);
});

test('calendar months that start on a Monday and span six weeks', () => {
  assert.equal(calendarMonth([], '2027-02', TODAY).weeks[0].days[0].date, '2027-02-01');
  assert.equal(calendarMonth([], '2027-02', TODAY).weeks.length, 4);
  assert.equal(calendarMonth([], '2026-08', TODAY).weeks.length, 6);
});
