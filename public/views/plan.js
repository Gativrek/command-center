// Overview plan panels (SPECS 8.2-8.5): next steps, the timeline with its
// workload strip, and the month calendar. Main builds the data
// (lib/overview.js); this fetches and draws it whenever projects reload.

import { $, el } from '../dom.js';
import { dueText, daysBetween, longDate } from '../dates.js';
import { hueClass } from '../projects.js';
import { overviewRange, addDays, PRESETS } from '../components/gantt-model.js';
import { renderOverviewTimeline } from '../components/overview-timeline.js';
import { renderCalendar } from '../components/calendar.js';
import { cc } from '../cc.js';

const RANGE_KEY = 'overview-range';
const rangeName = () => (PRESETS[localStorage.getItem(RANGE_KEY)] ? localStorage.getItem(RANGE_KEY) : '3M');

let data = null;        // cc.overview.get
let month = null;       // YYYY-MM shown in the calendar
let seq = 0;            // drops answers that arrive after a newer request

const monthTitle = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
function shiftMonth(ym, n) {
  const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** Markdown emphasis and code marks off, for a one-line preview. */
const plainText = (md) => md.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]+/g, '').trim();

/* ── Next steps ─────────────────────────────────────────────────────────── */

function card(c, today) {
  const a = el('a', `next-card ${hueClass(c.id)}${c.overdueSince ? ' is-overdue' : ''}`);
  a.href = `#/p/${c.id}`;
  const head = el('div', 'next-head');
  const name = el('h3', 'next-name');
  const sq = el('span', 'psq');
  sq.setAttribute('aria-hidden', 'true');
  name.append(sq, c.name);
  head.append(name);
  if (c.deadline) {
    const d = daysBetween(today, c.deadline);
    const left = el('span', `next-left${d < 0 ? ' is-overdue' : ''}`, d < 0 ? `${-d} d over` : `${d} d`);
    left.title = `Deadline ${longDate(c.deadline)}, ${dueText(c.deadline, today)}`;
    head.append(left);
  }
  a.append(head);
  if (c.milestone) {
    const line = el('p', 'next-line');
    line.append(el('span', 'next-text', c.milestone.title),
      el('span', c.milestone.state === 'overdue' ? 'next-due is-overdue' : 'next-due', dueText(c.milestone.end, today)));
    a.append(line);
  }
  if (c.roadmapItem) {
    const r = c.roadmapItem;
    const line = el('p', 'next-line');
    line.append(el('span', 'next-text', `${r.phase}: ${plainText(r.text)}`), el('span', 'next-due', `${r.checked}/${r.total}`));
    line.title = `${r.phase}: ${plainText(r.text)}`;
    a.append(line);
  }
  if (!c.milestone && !c.roadmapItem) a.append(el('p', 'next-line next-none', 'No milestones yet'));
  return a;
}

function paintNext() {
  const { cards, nothing } = data.nextSteps;
  const host = $('#next-cards');
  host.replaceChildren(...cards.map((c) => card(c, data.today)));
  const none = $('#next-nothing');
  none.hidden = !nothing.length;
  none.replaceChildren();
  if (nothing.length) {
    none.append(el('span', 'next-key', 'Nothing scheduled'));
    nothing.forEach((p, i) => {
      const link = el('a', null, p.name);
      link.href = `#/p/${p.id}`;
      none.append(i ? ', ' : ' ', link);
    });
  }
  const total = cards.length + nothing.length;
  // No projects: this panel stands in for Next steps, Timeline and Calendar (SPECS 4).
  $('#next-title').textContent = total ? 'Next steps' : 'No projects yet';
  $('#next-sub').hidden = !!total;
  $('#next-sub').textContent = total ? '' : `Create one with + New project${$('#suggestions').hidden ? '' : ', or add a suggested folder above'}.`;
}

/* ── Timeline and workload ─────────────────────────────────────────────── */

async function paintTimeline(mySeq) {
  const name = rangeName();
  for (const b of document.querySelectorAll('#otl-range [data-range]')) b.setAttribute('aria-pressed', String(b.dataset.range === name));
  const range = overviewRange(name, data.today);
  const workload = await cc.overview.workload({ start: range.start, end: addDays(range.start, range.days - 1) }).catch(() => []);
  if (mySeq !== seq) return;
  renderOverviewTimeline($('#otl'), { lanes: data.lanes, workload, range, today: data.today });
}

/* ── Calendar ──────────────────────────────────────────────────────────── */

async function paintCalendar(mySeq) {
  month ||= data.today.slice(0, 7);
  $('#cal-title').textContent = monthTitle(month);
  const m = await cc.overview.calendar(month).catch(() => null);
  if (mySeq !== seq || !m) return;
  renderCalendar($('#calendar'), m, data.today);
}

/* ── Entry ─────────────────────────────────────────────────────────────── */

/** Re-read and redraw everything. Called whenever projects reload. */
export async function refreshPlan() {
  const mySeq = ++seq;
  let next;
  try {
    next = await cc.overview.get();
  } catch (err) {
    if (mySeq === seq) $('#next-sub').textContent = `Couldn't build the overview: ${err.message}`;
    return;
  }
  if (mySeq !== seq) return;
  data = next;
  const any = data.nextSteps.cards.length + data.nextSteps.nothing.length > 0;
  $('#otl-panel').hidden = !any;
  $('#cal-panel').hidden = !any;
  paintNext();
  if (any) await Promise.all([paintTimeline(mySeq), paintCalendar(mySeq)]);
}

export function initPlan() {
  for (const b of document.querySelectorAll('#otl-range [data-range]')) {
    b.addEventListener('click', () => {
      localStorage.setItem(RANGE_KEY, b.dataset.range);
      if (data) paintTimeline(seq);
    });
  }
  const go = (n) => {
    if (!data) return;
    month = n === 0 ? data.today.slice(0, 7) : shiftMonth(month || data.today.slice(0, 7), n);
    paintCalendar(seq);
  };
  $('#cal-prev').addEventListener('click', () => go(-1));
  $('#cal-next').addEventListener('click', () => go(1));
  $('#cal-today').addEventListener('click', () => go(0));
}
