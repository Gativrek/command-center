// Last mile entries (SPECS 5.1, 8.1): drawn on Overview and on Shipping.
// Every stall gets a dimension line on one shared day scale, so a 157-day
// stall reads as three times a 52-day one.

import { el } from '../dom.js';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const NS = 'http://www.w3.org/2000/svg';

/** A stable hue for a title that has no project of its own. */
export function hueFor(text) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return `hue-${h % 6}`;
}

export const initial = (text) => (String(text).match(/[\p{L}\p{N}]/u)?.[0] || '?').toUpperCase();

function dateLabel(generatedAt, days) {
  const d = new Date(generatedAt);
  d.setDate(d.getDate() - days);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function arrow(side) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', '8');
  svg.setAttribute('height', '8');
  svg.setAttribute('viewBox', '0 0 8 8');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `dim-arrow dim-${side}`);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', side === 'start' ? 'M0 4L8 0V8Z' : 'M8 4L0 0V8Z');
  svg.append(p);
  return svg;
}

/** The dimension line: last commit → today, scaled against the longest stall. */
function dimension(item, maxDays, generatedAt) {
  const wrap = el('div', 'dim');
  const line = el('div', 'dim-line');
  line.style.width = `${Math.max(8, (item.days / maxDays) * 100)}%`;
  line.append(arrow('start'), arrow('end'));
  const labels = el('div', 'dim-labels');
  labels.style.width = line.style.width;
  labels.append(el('span', null, `${dateLabel(generatedAt, item.days)} · last commit`), el('span', null, 'Today'));
  wrap.append(line, labels);
  return wrap;
}

function nextStep(item) {
  if (!item.action) return null;
  if (item.actionIsCommand) {
    const cmd = el('div', 'cmd');
    cmd.append(el('code', null, item.action));
    return cmd;
  }
  const step = el('div', 'step');
  step.append(el('span', 'step-label', 'Next'), el('span', null, item.action));
  return step;
}

export function lastMileItem(item, { maxDays, generatedAt }) {
  const row = el('article', `lm ${hueFor(item.title)}`);
  const badge = el('div', 'lm-badge', initial(item.title));
  badge.setAttribute('aria-hidden', 'true');

  const body = el('div', 'lm-body');
  body.append(el('h3', null, item.title));
  if (item.note) body.append(el('p', 'lm-note', item.note));
  if (item.blocker) body.append(el('span', 'pill pill-stall', `Blocked: ${item.blocker}`));

  const count = el('div', 'lm-count');
  count.append(el('b', null, item.days ?? '—'), el('span', null, item.days === 1 ? 'day still' : 'days still'));

  row.append(badge, body, count);
  if (item.days != null && maxDays > 0) row.append(dimension(item, maxDays, generatedAt));
  const step = nextStep(item);
  if (step) row.append(step);
  return row;
}

/** Fill `host` with the Last mile entries, or the all-clear line. */
export function renderLastMileList(host, items, generatedAt) {
  host.replaceChildren();
  if (!items.length) {
    const clear = el('div', 'clear');
    clear.append(el('b', null, 'All clear'), el('span', null, 'Nothing finished is sitting unshipped.'));
    host.append(clear);
    return;
  }
  const maxDays = Math.max(...items.map((i) => i.days ?? 0));
  for (const item of items) host.append(lastMileItem(item, { maxDays, generatedAt }));
}
