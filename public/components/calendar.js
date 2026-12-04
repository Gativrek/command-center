// Month calendar (SPECS 8.5). lib/overview.js lays out the weeks, rows and
// overflow; this draws them as a CSS grid, weeks starting Monday.

import { el } from '../dom.js';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const STATE_TEXT = { done: 'done', overdue: 'overdue', upcoming: 'upcoming', deadline: 'deadline' };

const hrefOf = (item) => (item.milestoneId ? `#/p/${item.projectId}/m/${item.milestoneId}` : `#/p/${item.projectId}`);

function itemLink(seg) {
  const a = el('a', `cal-item cal-${seg.kind} cal-${seg.state}${seg.continuesLeft ? ' cont-left' : ''}${seg.continuesRight ? ' cont-right' : ''}`, seg.label);
  a.href = hrefOf(seg);
  a.title = `${seg.label}\n${seg.start === seg.end ? seg.end : `${seg.start} – ${seg.end}`} · ${STATE_TEXT[seg.state]}`;
  a.style.gridColumn = `${seg.col1 + 1} / ${seg.col2 + 2}`;
  return a;
}

/** month: calendarMonth output; today: YYYY-MM-DD. */
export function renderCalendar(host, month, today) {
  const grid = el('div', 'cal');
  const head = el('div', 'cal-head');
  for (const d of WEEKDAYS) head.append(el('span', null, d));
  grid.append(head);
  for (const week of month.weeks) {
    const w = el('div', 'cal-week');
    const days = el('div', 'cal-days');
    week.days.forEach((d) => {
      const cell = el('span', `cal-day${d.inMonth ? '' : ' out'}${d.date === today ? ' today' : ''}`, String(Number(d.date.slice(8))));
      days.append(cell);
    });
    w.append(days);
    for (const row of week.rows) {
      const r = el('div', 'cal-row');
      for (const seg of row) r.append(itemLink(seg));
      w.append(r);
    }
    const moreDates = Object.keys(week.more);
    if (moreDates.length) {
      const r = el('div', 'cal-row cal-more-row');
      for (const date of moreDates) {
        const items = week.more[date];
        const col = week.days.findIndex((d) => d.date === date);
        const chip = el('details', 'cal-more');
        chip.style.gridColumn = `${col + 1} / ${col + 2}`;
        chip.title = items.map((it) => it.label).join('\n');   // hover lists them; a click opens a list of links
        chip.append(el('summary', null, `+${items.length} more`));
        const list = el('div', 'cal-more-list');
        for (const it of items) {
          const a = el('a', `cal-more-item cal-${it.state}`, it.label);
          a.href = hrefOf(it);
          list.append(a);
        }
        chip.append(list);
        r.append(chip);
      }
      w.append(r);
    }
    grid.append(w);
  }
  host.replaceChildren(grid);
}
