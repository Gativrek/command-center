// Gantt chart (SPECS 6.2): draws what gantt-model.js lays out, as SVG.
// Colours come from CSS classes, so both themes follow the stylesheet.

import { layout } from './gantt-model.js';

const NS = 'http://www.w3.org/2000/svg';
const LABEL_WIDTH = 200;
const EDGE_PAD = 14;      // room right of the plot for clip arrows
const ROW_HEIGHT = 30;
const TOP = 36;           // month labels, then today/deadline labels
const BAR_HEIGHT = 12;
const DIAMOND = 6;
const ARROW = 7;

function s(tag, attrs = {}, text) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, String(v));
  if (text != null) node.textContent = text;
  return node;
}

const shortDate = (iso, today) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined,
  { month: 'short', day: 'numeric', ...(iso.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}) });

const STATE_TEXT = { done: 'Done', overdue: 'Overdue', upcoming: 'Upcoming', active: 'In progress', pending: 'Not started' };

function hoverText(row, today) {
  if (row.phase) {
    let dates;
    if (row.kind === 'label') dates = row.tag ? `No dates (${row.tag})` : 'No ticks yet';
    else if (!row.start) dates = `Closed ${shortDate(row.end, today)}`;
    else if (row.openRight) dates = `${shortDate(row.start, today)} – today`;
    else dates = `${shortDate(row.start, today)} – ${shortDate(row.end, today)}`;
    const count = row.total ? `\n${row.checked}/${row.total} checked` : '';
    return `${row.group ? `${row.group} · ` : ''}${row.title}\n${dates}${count}\n${STATE_TEXT[row.state]}`;
  }
  const dates = row.start ? `${shortDate(row.start, today)} – ${shortDate(row.end, today)}` : shortDate(row.end, today);
  return `${row.title}\n${dates}\n${STATE_TEXT[row.state]}`;
}

function fitLabel(text, max) {
  const chars = Math.floor(max / 7);
  return text.length > chars ? `${text.slice(0, chars - 1)}…` : text;
}

/** Arrow pointing `dir` ('left' | 'right') with its tip at x. */
function arrow(x, cy, dir, cls) {
  const b = dir === 'right' ? x - ARROW : x + ARROW;
  return s('polygon', { points: `${x},${cy} ${b},${cy - ARROW / 1.4} ${b},${cy + ARROW / 1.4}`, class: cls });
}

function draw(host, opts) {
  const width = Math.max(host.clientWidth, LABEL_WIDTH + 200);
  const L = layout({
    milestones: opts.milestones, phases: opts.phases || [], history: opts.history ?? null,
    deadline: opts.deadline, today: opts.today, preset: opts.preset,
    width: width - EDGE_PAD, labelWidth: LABEL_WIDTH, rowHeight: ROW_HEIGHT, top: TOP,
  });
  const height = L.height;
  const svg = s('svg', { class: 'gantt', width, height, viewBox: `0 0 ${width} ${height}`, role: 'img',
    'aria-label': `Timeline of ${L.phaseCount} roadmap phases and ${opts.milestones.length} milestones` });
  const plotTop = TOP - 4;

  // Grid: weeks, then months over them.
  for (const x of L.weeks) svg.append(s('line', { x1: x, x2: x, y1: plotTop, y2: height, class: 'g-week' }));
  for (const m of L.months) {
    if (m.x > L.plotLeft) svg.append(s('line', { x1: m.x, x2: m.x, y1: 0, y2: height, class: 'g-month' }));
    svg.append(s('text', { x: m.x + 4, y: 12, class: 'g-month-label' }, m.label));
  }
  svg.append(s('line', { x1: L.plotLeft, x2: L.plotRight, y1: plotTop, y2: plotTop, class: 'g-axis' }));

  // Rows.
  L.rows.forEach((row, i) => {
    const g = s('g', { class: `g-row g-${row.state}${row.phase ? ' g-phase' : ''}`, 'data-id': row.id, tabindex: 0, role: 'button' });
    const cy = row.y + ROW_HEIGHT / 2;
    g.append(s('title', {}, hoverText(row, opts.today)));
    g.append(s('rect', { x: 0, y: row.y, width, height: ROW_HEIGHT, class: `g-hit${i % 2 ? ' g-alt' : ''}` }));
    g.append(s('text', { x: 4, y: cy + 4, class: 'g-label' }, fitLabel(row.title, LABEL_WIDTH - 16)));
    if (row.kind === 'label') {
      if (row.tag) g.append(s('text', { x: L.plotLeft + 8, y: cy + 4, class: 'g-tag' }, row.tag));
    } else if (row.outside) {
      const tip = row.outside === 'left' ? L.plotLeft - 2 : L.plotRight + EDGE_PAD - 2;
      g.append(arrow(tip, cy, row.outside, 'g-mark'));
      const date = shortDate(row.end, opts.today);   // a closed phase has only an end
      g.append(row.outside === 'left'
        ? s('text', { x: L.plotLeft + 8, y: cy + 4, class: 'g-edge-label' }, `← ${row.start ? `${shortDate(row.start, opts.today)} – ` : ''}${date}`)
        : s('text', { x: L.plotRight - 8, y: cy + 4, class: 'g-edge-label', 'text-anchor': 'end' }, `${date} →`));
    } else if (row.kind === 'bar') {
      g.append(s('rect', { x: row.x1, y: cy - BAR_HEIGHT / 2, width: Math.max(row.x2 - row.x1, 2), height: BAR_HEIGHT, rx: 2, class: 'g-mark' }));
      if (row.clipLeft) g.append(arrow(row.x1 - 2, cy, 'left', 'g-mark'));
      if (row.clipRight) g.append(arrow(row.x2 + ARROW + 2, cy, 'right', 'g-mark'));
      else if (row.openRight) g.append(s('line', { x1: row.x2, x2: Math.min(row.x2 + 14, L.plotRight + EDGE_PAD), y1: cy, y2: cy, class: 'g-open' }));
    } else {
      const d = DIAMOND;
      g.append(s('polygon', { points: `${row.cx},${cy - d} ${row.cx + d},${cy} ${row.cx},${cy + d} ${row.cx - d},${cy}`, class: 'g-mark' }));
    }
    svg.append(g);
  });

  if (L.phaseCount && L.rows.length > L.phaseCount) {
    const y = TOP + L.phaseCount * ROW_HEIGHT;
    svg.append(s('line', { x1: 0, x2: width, y1: y, y2: y, class: 'g-divider' }));
  }

  if (!L.rows.length) {
    svg.append(s('text', { x: 4, y: TOP + ROW_HEIGHT / 2 + 4, class: 'g-empty' }, 'No milestones yet. Add one below.'));
  }

  // Today and deadline lines go on top of the rows.
  if (L.today.visible) {
    svg.append(s('line', { x1: L.today.x, x2: L.today.x, y1: plotTop, y2: height, class: 'g-today' }));
    svg.append(s('text', { x: L.today.x, y: 27, class: 'g-today-label', 'text-anchor': 'middle' }, 'Today'));
  }
  if (L.deadline) {
    const d = L.deadline;
    const label = `Deadline ${shortDate(d.date, opts.today)}`;
    if (!d.edge) {
      svg.append(s('line', { x1: d.x, x2: d.x, y1: plotTop, y2: height, class: 'g-deadline' }));
      // Label on the side away from today, so the two never overlap; flipped near the right edge.
      const leftward = d.date < opts.today || d.x > L.plotRight - 110;
      svg.append(s('text', { x: leftward ? d.x - 4 : d.x + 4, y: 27, class: 'g-deadline-label', 'text-anchor': leftward ? 'end' : 'start' }, label));
    } else {
      const tip = d.edge === 'left' ? L.plotLeft - 2 : L.plotRight + EDGE_PAD - 2;
      svg.append(arrow(tip, 23, d.edge, 'g-deadline-mark'));
      svg.append(d.edge === 'left'
        ? s('text', { x: L.plotLeft + 8, y: 27, class: 'g-deadline-label' }, `← ${label}`)
        : s('text', { x: L.plotRight - 4, y: 27, class: 'g-deadline-label', 'text-anchor': 'end' }, `${label} →`));
    }
  }

  host.replaceChildren(svg);
}

/**
 * Render into `host` and keep it sized to the host's width.
 * opts: { milestones, phases, history, deadline, today, preset, onPick(id) }
 * onPick gets a milestone id, or `phase:<index>` for a roadmap phase.
 */
export function renderGantt(host, opts) {
  host._gantt = opts;
  if (!host._ganttWired) {
    host._ganttWired = true;
    let lastWidth = 0;
    new ResizeObserver(() => {
      if (host.clientWidth !== lastWidth && host._gantt) {
        lastWidth = host.clientWidth;
        draw(host, host._gantt);
      }
    }).observe(host);
    const pick = (e) => {
      const g = e.target.closest?.('.g-row');
      if (g && host._gantt?.onPick) host._gantt.onPick(g.dataset.id);
    };
    host.addEventListener('click', pick);
    host.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e); } });
  }
  draw(host, opts);
}
