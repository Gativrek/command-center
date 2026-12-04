// Gantt layout (SPECS 6.2): ranges, date → x, row order, states, phase
// shapes and edge markers. Pure: no DOM, so node --test checks it like lib/. gantt.js draws
// what this returns.
//
// Days are whole calendar days. A day occupies [x(day), x(day) + pxPerDay):
// bars run from the start of their first day to the end of their last, and
// points (diamonds, today, deadline) sit at the middle of their day.

import { daysBetween } from '../dates.js';

export const PRESETS = { '1M': 30, '3M': 91, '6M': 182 };
export const PRESET_NAMES = ['1M', '3M', '6M', 'All'];
export const DEFAULT_PRESET = '3M';
const ALL_MARGIN = 7;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Add days to YYYY-MM-DD (UTC arithmetic, so DST never shifts a day). */
export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const weekday = (iso) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;   // 0 = Monday

/**
 * { start, days }: the window starts on `start` and covers `days` whole days.
 * Presets put today one third of the way in; All spans every date shown
 * (milestones, deadline, today) with 7 days of margin each side.
 */
export function computeRange(preset, today, { milestones = [], deadline = null, phases = [] } = {}) {
  if (PRESETS[preset]) {
    const days = PRESETS[preset];
    return { start: addDays(today, -Math.round(days / 3)), days };
  }
  const dates = [today];
  if (deadline) dates.push(deadline);
  for (const m of [...milestones, ...phases]) {
    if (m.start) dates.push(m.start);
    if (m.end) dates.push(m.end);
  }
  dates.sort();   // phases contribute their tick and closed dates
  const start = addDays(dates[0], -ALL_MARGIN);
  const last = addDays(dates.at(-1), ALL_MARGIN);
  return { start, days: daysBetween(start, last) + 1 };
}

/** done (muted), overdue (undone and end before today), upcoming (accent). */
export function milestoneState(m, today) {
  if (m.done) return 'done';
  return m.end < today ? 'overdue' : 'upcoming';
}

/** By end, then start, then title (SPECS 6.2, 6.3). */
export function sortMilestones(list) {
  return [...list].sort((a, b) =>
    a.end.localeCompare(b.end)
    || (a.start || a.end).localeCompare(b.start || b.end)
    || a.title.localeCompare(b.title));
}

/**
 * How a roadmap phase is drawn (SPECS 6.2). `history` is 'git' or null.
 * { kind: 'bar' | 'diamond' | 'label', start, end, openRight, state, tag }
 */
export function phaseShape(phase, today, history) {
  const state = phase.status;   // done, active, pending
  if (phase.closedAt && !phase.start) return { kind: 'diamond', start: null, end: phase.closedAt, state, tag: null };
  if (state === 'done' && phase.start && phase.end) return { kind: 'bar', start: phase.start, end: phase.end, state, tag: null };
  if (state === 'active' && phase.start) return { kind: 'bar', start: phase.start, end: today < phase.start ? phase.start : today, openRight: true, state, tag: null };
  if (state === 'pending') return { kind: 'label', state, tag: null };
  return { kind: 'label', state, tag: history ? 'undated' : 'no history' };
}

/**
 * Everything gantt.js needs to draw. Phases (in file order) come first, then
 * milestones by end.
 * { milestones, phases, history, deadline, today, preset, width, labelWidth, rowHeight, top }
 */
export function layout({ milestones = [], phases = [], history = null, deadline = null, today, preset = DEFAULT_PRESET, width, labelWidth = 200, rowHeight = 30, top = 28 }) {
  const shapes = phases.map((p) => ({ phase: p, ...phaseShape(p, today, history) }));
  const dated = shapes.filter((x) => x.kind !== 'label').map((x) => ({ start: x.start, end: x.end }));
  const range = computeRange(preset, today, { milestones, deadline, phases: dated });
  const plotLeft = labelWidth;
  const plotRight = Math.max(plotLeft + 1, width);
  const { pxPerDay, x, mid, inside } = makeScale(range, plotLeft, plotRight);
  const end = addDays(range.start, range.days);   // first day after the window

  // Place a row's mark: a bar over whole days, a diamond mid-day, or edge info.
  const place = (row, start, end) => {
    if (start) {
      let x1 = x(start);
      let x2 = x(end) + pxPerDay;
      if (x2 <= plotLeft) return { ...row, kind: 'bar', outside: 'left' };
      if (x1 >= plotRight) return { ...row, kind: 'bar', outside: 'right' };
      const clipLeft = x1 < plotLeft;
      const clipRight = x2 > plotRight;
      x1 = Math.max(x1, plotLeft);
      x2 = Math.min(x2, plotRight);
      return { ...row, kind: 'bar', x1, x2, clipLeft, clipRight };
    }
    const cx = mid(end);
    if (!inside(cx)) return { ...row, kind: 'diamond', outside: cx < plotLeft ? 'left' : 'right' };
    return { ...row, kind: 'diamond', cx };
  };

  const phaseRows = shapes.map((sh, i) => {
    const p = sh.phase;
    const row = {
      id: `phase:${i}`, phase: true, title: p.title, group: p.group ?? null, start: sh.start ?? null, end: sh.end ?? null,
      state: sh.state, tag: sh.tag, openRight: !!sh.openRight, y: top + i * rowHeight, outside: null,
      checked: p.items.filter((it) => it.checked).length, total: p.items.length, closedAt: p.closedAt ?? null,
    };
    return sh.kind === 'label' ? { ...row, kind: 'label' } : place(row, sh.start, sh.end);
  });
  const msRows = sortMilestones(milestones).map((m, i) => {
    const row = { id: m.id, phase: false, title: m.title, start: m.start || null, end: m.end, state: milestoneState(m, today), y: top + (phaseRows.length + i) * rowHeight, outside: null };
    return place(row, m.start, m.end);
  });
  const rows = [...phaseRows, ...msRows];

  const todayX = mid(today);
  let deadlineMark = null;
  if (deadline) {
    const dx = mid(deadline);
    deadlineMark = inside(dx)
      ? { date: deadline, x: dx, edge: null }
      : { date: deadline, x: dx < plotLeft ? plotLeft : plotRight, edge: dx < plotLeft ? 'left' : 'right' };
  }

  const { weeks, months } = gridMarks(range, x, plotLeft);

  return {
    range: { ...range, end },
    plotLeft,
    plotRight,
    pxPerDay,
    height: top + Math.max(rows.length, 1) * rowHeight + 8,
    rows,
    phaseCount: phaseRows.length,
    today: { x: todayX, visible: inside(todayX) },
    deadline: deadlineMark,
    weeks,
    months,
  };
}

/** Whole-day scale over [plotLeft, plotRight] for `range` ({ start, days }). */
export function makeScale(range, plotLeft, plotRight) {
  const pxPerDay = (plotRight - plotLeft) / range.days;
  const x = (iso) => plotLeft + daysBetween(range.start, iso) * pxPerDay;
  return { pxPerDay, x, mid: (iso) => x(iso) + pxPerDay / 2, inside: (px) => px >= plotLeft && px <= plotRight };
}

/** Week lines on Mondays; month labels on the 1st, plus the partial first month when there is room. */
export function gridMarks(range, x, plotLeft) {
  const weeks = [];
  const months = [];
  for (let i = 0; i < range.days; i++) {
    const d = addDays(range.start, i);
    if (weekday(d) === 0) weeks.push(x(d));
    if (d.endsWith('-01')) months.push({ x: x(d), label: monthLabel(d) });
  }
  const MIN_LABEL_GAP = 40;
  if (!range.start.endsWith('-01') && (!months.length || months[0].x - plotLeft >= MIN_LABEL_GAP)) {
    months.unshift({ x: plotLeft, label: monthLabel(range.start) });
  }
  return { weeks, months };
}

/** Overview range (SPECS 8.3): the preset's length, starting 14 days before today. */
export const OVERVIEW_LEAD = 14;
export function overviewRange(preset, today) {
  const days = PRESETS[preset] || PRESETS[DEFAULT_PRESET];
  return { start: addDays(today, -OVERVIEW_LEAD), days };
}

/** "Jan 2027" in January and for the first label, otherwise "Feb". */
function monthLabel(iso) {
  const m = Number(iso.slice(5, 7)) - 1;
  return m === 0 ? `${MONTHS[m]} ${iso.slice(0, 4)}` : MONTHS[m];
}
