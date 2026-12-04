// Overview (SPECS 8): next steps, the cross-project timeline, the workload
// strip and the month calendar, built from projects.json, parsed roadmaps and
// today's date. Everything here is dates, never pixels: the page places them.
// Archived projects are left out everywhere.

import { addDays, mondayOf } from './dates.js';

const RECENT_DONE_DAYS = 14;
export const CALENDAR_ROWS = 3;

const active = (projects) => (projects || []).filter((p) => !p.archived);
const undone = (p) => (p.milestones || []).filter((m) => !m.done);
const byEnd = (a, b) => a.end.localeCompare(b.end) || (a.start || a.end).localeCompare(b.start || b.end) || a.title.localeCompare(b.title);

export function milestoneState(m, today) {
  if (m.done) return 'done';
  return m.end < today ? 'overdue' : 'upcoming';
}

/** First unchecked item in the first phase that is not done, or null. */
export function nextRoadmapItem(phases) {
  for (const phase of phases || []) {
    if (phase.status === 'done') continue;
    const item = phase.items.find((i) => !i.checked);
    if (!item) continue;
    return { phase: phase.title, text: item.text, checked: phase.items.filter((i) => i.checked).length, total: phase.items.length };
  }
  return null;
}

/* ── 8.2 Next steps ────────────────────────────────────────────────────────── */

/**
 * { cards, nothing }. roadmaps: { [id]: phases | null }; lastCommit: { [id]: ISO time | null }.
 * Order: overdue (oldest first), then nearest upcoming date, then undated with
 * a roadmap item left, by latest commit.
 */
export function nextSteps(projects, { roadmaps = {}, lastCommit = {}, today }) {
  const cards = [];
  const nothing = [];
  for (const p of active(projects)) {
    const open = undone(p).sort(byEnd);
    const milestone = open[0] ?? null;
    const roadmapItem = nextRoadmapItem(roadmaps[p.id]);
    const dates = [...open.map((m) => m.end), ...(p.deadline ? [p.deadline] : [])].sort();
    if (!dates.length && !roadmapItem) {
      nothing.push({ id: p.id, name: p.name });
      continue;
    }
    const overdueSince = dates[0] && dates[0] < today ? dates[0] : null;
    const nextDate = dates.find((d) => d >= today) ?? null;
    cards.push({
      id: p.id, name: p.name, deadline: p.deadline ?? null, overdueSince, nextDate,
      milestone: milestone && { id: milestone.id, title: milestone.title, start: milestone.start || null, end: milestone.end, state: milestoneState(milestone, today) },
      roadmapItem, lastCommit: lastCommit[p.id] ?? null,
    });
  }
  const rank = (c) => (c.overdueSince ? 0 : c.nextDate ? 1 : 2);
  cards.sort((a, b) => rank(a) - rank(b)
    || (rank(a) === 0 ? a.overdueSince.localeCompare(b.overdueSince) : 0)
    || (rank(a) === 1 ? a.nextDate.localeCompare(b.nextDate) : 0)
    || (rank(a) === 2 ? (b.lastCommit || '').localeCompare(a.lastCommit || '') : 0)
    || a.name.localeCompare(b.name));
  return { cards, nothing };
}

/* ── 8.3 Timeline ──────────────────────────────────────────────────────────── */

/** Pack items ({ start, end }) into rows by calendar days: first row whose last item ends before this one starts. */
export function packLanes(items) {
  const rows = [];
  const sorted = [...items].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  for (const item of sorted) {
    const row = rows.find((r) => r.at(-1).end < item.start);
    if (row) row.push(item);
    else rows.push([item]);
  }
  return rows;
}

/**
 * One lane per project with milestones to show or a deadline:
 * [{ id, name, deadline, rows: [[item]] }], item = { projectId, milestoneId,
 * title, start, end, kind: 'bar' | 'diamond', state }. Undone milestones, plus
 * done ones that ended in the last 14 days.
 */
export function timelineLanes(projects, today) {
  const since = addDays(today, -RECENT_DONE_DAYS);
  const lanes = [];
  for (const p of active(projects)) {
    const items = (p.milestones || [])
      .filter((m) => !m.done || m.end >= since)
      .map((m) => ({
        projectId: p.id, milestoneId: m.id, title: m.title, start: m.start || m.end, end: m.end,
        kind: m.start ? 'bar' : 'diamond', state: milestoneState(m, today),
      }));
    if (!items.length && !p.deadline) continue;
    lanes.push({ id: p.id, name: p.name, deadline: p.deadline ?? null, rows: packLanes(items) });
  }
  return lanes;
}

/* ── 8.4 Workload ──────────────────────────────────────────────────────────── */

export function workloadLevel(count, warn) {
  if (count >= warn) return 'warn';
  return Math.min(count, 2);
}

/**
 * One entry per ISO week touching [start, end]: { monday, sunday, count, level, items }.
 * Counts undone milestones whose span meets the week (end-only: its end week)
 * and deadlines in the week.
 */
export function workloadWeeks(projects, { start, end, warn = 3 }) {
  const weeks = [];
  for (let monday = mondayOf(start); monday <= end; monday = addDays(monday, 7)) {
    const sunday = addDays(monday, 6);
    const items = [];
    for (const p of active(projects)) {
      for (const m of undone(p)) {
        if ((m.start || m.end) <= sunday && m.end >= monday) items.push({ projectId: p.id, project: p.name, title: m.title, kind: 'milestone' });
      }
      if (p.deadline && p.deadline >= monday && p.deadline <= sunday) items.push({ projectId: p.id, project: p.name, title: 'Deadline', kind: 'deadline' });
    }
    weeks.push({ monday, sunday, count: items.length, level: workloadLevel(items.length, warn), items });
  }
  return weeks;
}

/* ── 8.5 Calendar ──────────────────────────────────────────────────────────── */

/**
 * The month `ym` (YYYY-MM) as week rows, Monday first:
 * { month, weeks: [{ days: [{ date, inMonth }], rows: [[seg]], more: { [date]: [item] } }] }
 * seg = { ...item, col1, col2, continuesLeft, continuesRight } with columns 0-6.
 * Items: every milestone (done ones too) and deadlines. At most CALENDAR_ROWS
 * rows per week; the rest go to `more` on each day they cover.
 */
export function calendarMonth(projects, ym, today) {
  const first = `${ym}-01`;
  const items = [];
  for (const p of active(projects)) {
    for (const m of p.milestones || []) {
      items.push({
        projectId: p.id, milestoneId: m.id, label: `${p.name} · ${m.title}`, start: m.start || m.end, end: m.end,
        kind: m.start ? 'bar' : 'chip', state: milestoneState(m, today),
      });
    }
    if (p.deadline) items.push({ projectId: p.id, milestoneId: null, label: `${p.name} · Deadline`, start: p.deadline, end: p.deadline, kind: 'chip', state: 'deadline' });
  }
  const weeks = [];
  for (let monday = mondayOf(first); monday.slice(0, 7) <= ym; monday = addDays(monday, 7)) {
    const sunday = addDays(monday, 6);
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i);
      return { date, inMonth: date.slice(0, 7) === ym };
    });
    const here = items.filter((it) => it.start <= sunday && it.end >= monday);
    const segs = here.map((it) => {
      const s = it.start < monday ? monday : it.start;
      const e = it.end > sunday ? sunday : it.end;
      return { ...it, segStart: s, segEnd: e, col1: days.findIndex((d) => d.date === s), col2: days.findIndex((d) => d.date === e), continuesLeft: it.start < monday, continuesRight: it.end > sunday };
    });
    const packed = packLanes(segs.map((sg) => ({ ...sg, start: sg.segStart, end: sg.segEnd })));
    const rows = packed.slice(0, CALENDAR_ROWS);
    const more = {};
    for (const sg of packed.slice(CALENDAR_ROWS).flat()) {
      for (let c = sg.col1; c <= sg.col2; c++) (more[days[c].date] ||= []).push(sg);
    }
    weeks.push({ days, rows, more });
  }
  return { month: ym, weeks };
}
