// Commit heatmap (SPECS 8.6): 53 week columns, Monday to Sunday rows,
// drawn as a CSS grid. Data comes ready-made from lib/heatmap.js via main;
// this only draws it.

import { el, plural } from '../dom.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAY_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', ''];

const fmtDay = (iso) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

/** Four levels from the quartiles of this view's non-zero days. */
function levels(values) {
  const nz = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (!nz.length) return () => 0;
  const q = (p) => nz[Math.floor(p * (nz.length - 1))];
  const [q1, q2, q3] = [q(0.25), q(0.5), q(0.75)];
  return (v) => (v <= 0 ? 0 : v <= q1 ? 1 : v <= q2 ? 2 : v <= q3 ? 3 : 4);
}

function stat(value, label) {
  const node = el('div', 'heat-stat');
  node.append(el('b', null, value), el('span', null, label));
  return node;
}

export function renderHeatmap(host, data, mode) {
  const key = mode === 'public' ? 'public' : 'all';
  const t = data.totals[key];
  const level = levels(data.days.map((d) => d[key]));

  const totals = el('div', 'heat-totals');
  totals.append(
    stat(t.commits.toLocaleString(), `${plural(t.commits, 'commit')} in 53 weeks`),
    stat(String(t.streak), `${plural(t.streak, 'day')} current streak`),
    t.busiest
      ? stat(String(t.busiest.count), `busiest day · ${fmtDay(t.busiest.date)}`)
      : stat('—', 'busiest day'),
  );

  const weeks = data.days.length / 7;

  const months = el('div', 'heat-months');
  for (let w = 0; w < weeks; w++) {
    const week = data.days.slice(w * 7, w * 7 + 7);
    const first = week.find((d) => d.date.endsWith('-01'));
    months.append(el('span', null, first ? MONTHS[Number(first.date.slice(5, 7)) - 1] : ''));
  }

  const weekdays = el('div', 'heat-weekdays');
  for (const label of WEEKDAY_LABELS) weekdays.append(el('span', null, label));

  const grid = el('div', 'heat-grid');
  grid.setAttribute('role', 'img');
  grid.setAttribute('aria-label', `${t.commits} commits in the last 53 weeks`);
  for (const d of data.days) {
    const cell = el('div', `heat-cell l${d.future ? 0 : level(d[key])}`);
    if (d.future) cell.classList.add('future');
    else cell.title = `${d[key]} ${plural(d[key], 'commit')} · ${fmtDay(d.date)}`;
    if (d.date === data.today) cell.classList.add('today');
    grid.append(cell);
  }

  const heat = el('div', 'heat');
  heat.append(el('span'), months, weekdays, grid);
  host.replaceChildren(totals, heat);
}
