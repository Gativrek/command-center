// Overview timeline and workload strip (SPECS 8.3, 8.4), one SVG so the
// strip's weeks line up with the timeline's days. lib/overview.js packs the
// lanes and counts the weeks; this only places them.

import { makeScale, gridMarks, addDays } from './gantt-model.js';
import { hueClass } from '../projects.js';

const NS = 'http://www.w3.org/2000/svg';
const LABEL_WIDTH = 170;
const EDGE_PAD = 14;
const TOP = 36;
const ROW = 26;
const LANE_GAP = 6;
const BAR = 14;
const DIAMOND = 6;
const ARROW = 6;
const STRIP = 30;
const CHAR = 6.6;   // average width of an 11.5px label character

function s(tag, attrs = {}, text) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, String(v));
  if (text != null) node.textContent = text;
  return node;
}

const shortDate = (iso, today) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined,
  { month: 'short', day: 'numeric', ...(iso.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}) });
const STATE_TEXT = { done: 'Done', overdue: 'Overdue', upcoming: 'Upcoming' };

function arrow(x, cy, dir, cls) {
  const b = dir === 'right' ? x - ARROW : x + ARROW;
  return s('polygon', { points: `${x},${cy} ${b},${cy - ARROW / 1.4} ${b},${cy + ARROW / 1.4}`, class: cls });
}

function fit(text, px) {
  const chars = Math.floor(px / CHAR);
  if (chars >= text.length) return text;
  return chars >= 4 ? `${text.slice(0, chars - 1)}…` : null;
}

function draw(host, o) {
  const width = Math.max(host.clientWidth, LABEL_WIDTH + 240);
  const plotLeft = LABEL_WIDTH;
  const plotRight = width - EDGE_PAD;
  const { range, today } = o;
  const last = addDays(range.start, range.days - 1);
  const { pxPerDay, x, mid, inside } = makeScale(range, plotLeft, plotRight);

  const laneHeights = o.lanes.map((l) => Math.max(l.rows.length, 1) * ROW);
  const lanesBottom = TOP + laneHeights.reduce((a, b) => a + b + LANE_GAP, 0);
  const stripTop = lanesBottom + 6;
  const height = stripTop + STRIP + 4;
  const svg = s('svg', { class: 'gantt otl', width, height, viewBox: `0 0 ${width} ${height}`, role: 'img',
    'aria-label': `Milestones across ${o.lanes.length} projects, with weekly workload` });

  const { weeks, months } = gridMarks(range, x, plotLeft);
  for (const wx of weeks) svg.append(s('line', { x1: wx, x2: wx, y1: TOP - 4, y2: lanesBottom, class: 'g-week' }));
  for (const m of months) {
    if (m.x > plotLeft) svg.append(s('line', { x1: m.x, x2: m.x, y1: 0, y2: lanesBottom, class: 'g-month' }));
    svg.append(s('text', { x: m.x + 4, y: 12, class: 'g-month-label' }, m.label));
  }
  svg.append(s('line', { x1: plotLeft, x2: plotRight, y1: TOP - 4, y2: TOP - 4, class: 'g-axis' }));

  let y = TOP;
  o.lanes.forEach((lane, li) => {
    const h = laneHeights[li];
    const g = s('g', { class: `otl-lane ${hueClass(lane.id)}` });
    g.append(s('rect', { x: 0, y: y - 2, width, height: h + 4, class: `otl-band${li % 2 ? ' g-alt' : ''}` }));
    const name = s('a', { href: `#/p/${lane.id}`, class: 'otl-name' });
    name.append(s('rect', { x: 4, y: y + ROW / 2 - 5, width: 10, height: 10, rx: 2, class: 'otl-sq' }));
    name.append(s('text', { x: 22, y: y + ROW / 2 + 4, class: 'g-label' }, fit(lane.name, LABEL_WIDTH - 34) ?? lane.name.slice(0, 3)));
    name.append(s('title', {}, `Open ${lane.name}`));
    g.append(name);

    lane.rows.forEach((row, ri) => {
      const cy = y + ri * ROW + ROW / 2;
      for (const it of row) {
        const item = s('a', { href: `#/p/${it.projectId}/m/${it.milestoneId}`, class: `g-row otl-item g-${it.state}` });
        const dates = it.kind === 'bar' ? `${shortDate(it.start, today)} – ${shortDate(it.end, today)}` : shortDate(it.end, today);
        item.append(s('title', {}, `${lane.name} · ${it.title}\n${dates}\n${STATE_TEXT[it.state]}`));
        if (it.kind === 'bar') {
          let x1 = x(it.start);
          let x2 = x(it.end) + pxPerDay;
          if (x2 <= plotLeft) item.append(arrow(plotLeft + 2, cy, 'left', 'g-mark'));
          else if (x1 >= plotRight) item.append(arrow(plotRight + EDGE_PAD - 2, cy, 'right', 'g-mark'));
          else {
            const clipL = x1 < plotLeft;
            const clipR = x2 > plotRight;
            x1 = Math.max(x1, plotLeft);
            x2 = Math.min(x2, plotRight);
            item.append(s('rect', { x: x1, y: cy - BAR / 2, width: Math.max(x2 - x1, 2), height: BAR, rx: 2, class: 'g-mark' }));
            if (clipL) item.append(arrow(x1 - 1, cy, 'left', 'g-mark'));
            if (clipR) item.append(arrow(x2 + ARROW + 1, cy, 'right', 'g-mark'));
            const label = fit(it.title, x2 - x1 - 8);
            if (label) item.append(s('text', { x: x1 + 4, y: cy + 4, class: 'otl-bar-label' }, label));
          }
        } else {
          const cx = mid(it.end);
          if (!inside(cx)) item.append(arrow(cx < plotLeft ? plotLeft + 2 : plotRight + EDGE_PAD - 2, cy, cx < plotLeft ? 'left' : 'right', 'g-mark'));
          else item.append(s('polygon', { points: `${cx},${cy - DIAMOND} ${cx + DIAMOND},${cy} ${cx},${cy + DIAMOND} ${cx - DIAMOND},${cy}`, class: 'g-mark' }));
        }
        g.append(item);
      }
    });

    if (lane.deadline) {
      const dx = mid(lane.deadline);
      const mark = s('a', { href: `#/p/${lane.id}`, class: 'otl-deadline' });
      mark.append(s('title', {}, `${lane.name} · Deadline ${shortDate(lane.deadline, today)}`));
      if (inside(dx)) {
        mark.append(s('line', { x1: dx, x2: dx, y1: y - 2, y2: y + h + 2, class: 'g-deadline' }));
        mark.append(s('polygon', { points: `${dx},${y - 2} ${dx + 8},${y + 2} ${dx},${y + 6}`, class: 'g-deadline-mark' }));
      } else {
        const right = dx > plotRight;
        mark.append(arrow(right ? plotRight + EDGE_PAD - 2 : plotLeft + 2, y + 6, right ? 'right' : 'left', 'g-deadline-mark'));
      }
      g.append(mark);
    }
    svg.append(g);
    y += h + LANE_GAP;
  });

  if (!o.lanes.length) {
    svg.append(s('text', { x: 4, y: TOP + ROW / 2 + 4, class: 'g-empty' }, 'No milestones or deadlines yet.'));
  }

  // Workload strip: whole weeks counted, drawn only where they meet the range.
  svg.append(s('text', { x: 4, y: stripTop + STRIP / 2 + 4, class: 'g-label otl-strip-label' }, 'Workload'));
  for (const w of o.workload || []) {
    const a = w.monday < range.start ? range.start : w.monday;
    const b = w.sunday > last ? last : w.sunday;
    const x1 = x(a);
    const x2 = x(b) + pxPerDay;
    const cell = s('g', { class: `otl-week otl-w${w.level}` });
    const list = w.items.map((i) => `• ${i.project} · ${i.title}`).join('\n');
    cell.append(s('title', {}, `Week of ${shortDate(w.monday, today)}: ${w.count} ${w.count === 1 ? 'item' : 'items'}${list ? `\n${list}` : ''}`));
    cell.append(s('rect', { x: x1 + 1, y: stripTop, width: Math.max(x2 - x1 - 2, 1), height: STRIP, rx: 3, class: 'otl-cell' }));
    if (w.count && x2 - x1 > 14) cell.append(s('text', { x: (x1 + x2) / 2, y: stripTop + STRIP / 2 + 4, 'text-anchor': 'middle', class: 'otl-count' }, String(w.count)));
    svg.append(cell);
  }

  const tx = mid(today);
  if (inside(tx)) {
    svg.append(s('line', { x1: tx, x2: tx, y1: TOP - 4, y2: lanesBottom, class: 'g-today' }));
    svg.append(s('text', { x: tx, y: 27, class: 'g-today-label', 'text-anchor': 'middle' }, 'Today'));
  }
  host.replaceChildren(svg);
}

/** opts: { lanes, workload, range, today }. Keeps itself sized to the host. */
export function renderOverviewTimeline(host, opts) {
  host._otl = opts;
  if (!host._otlWired) {
    host._otlWired = true;
    let lastWidth = 0;
    new ResizeObserver(() => {
      if (host.clientWidth !== lastWidth && host._otl) {
        lastWidth = host.clientWidth;
        draw(host, host._otl);
      }
    }).observe(host);
  }
  draw(host, opts);
}
