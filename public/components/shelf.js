// The shipped shelf (SPECS 5.6): one book per published project. Thickness is
// commits relative to the others, colour is the main language (GitHub's
// colours), and each book gets one of five spine designs, never the same as
// the book beside it. The picks are seeded by the shelf's titles, so a refresh
// doesn't reshuffle them.

import { el } from '../dom.js';

export const LANG_COLOR = {
  TypeScript: '#3178c6', JavaScript: '#f1e05a', Kotlin: '#a97bff', Java: '#b07219', TeX: '#3d6117', MATLAB: '#e16737',
  Python: '#3572a5', 'Jupyter Notebook': '#da5b0b', C: '#555555', 'C++': '#f34b7d', 'C#': '#178600', Rust: '#dea584',
  Go: '#00add8', Swift: '#f05138', Ruby: '#701516', PHP: '#4f5d95', HTML: '#e34c26', CSS: '#663399', SCSS: '#c6538c',
  Vue: '#41b883', Svelte: '#ff3e00', Shell: '#89e051', PowerShell: '#012456', Lua: '#000080', Dart: '#00b4ab', R: '#198ce7', Julia: '#a270ba',
};
const OTHER = '#8a949a';
const CODE = {
  TypeScript: 'TS', JavaScript: 'JS', Kotlin: 'KT', TeX: 'TEX', MATLAB: 'ML', Python: 'PY', 'Jupyter Notebook': 'NB',
  'C++': 'C++', 'C#': 'C#', PowerShell: 'PS', Shell: 'SH',
};
const codeOf = (lang) => (lang ? CODE[lang] || lang.slice(0, 3).toUpperCase() : '—');

const DESIGNS = ['cloth', 'leather', 'label', 'jacket', 'paperback'];
const GILT = '#e6d29a';
const ROUND = 'linear-gradient(90deg,rgb(0 0 0 / .22),rgb(255 255 255 / .16) 30%,rgb(255 255 255 / 0) 62%,rgb(0 0 0 / .26))';
const WEAVE = 'repeating-linear-gradient(0deg,rgb(255 255 255 / .07) 0 1px,rgb(0 0 0 / 0) 1px 3px)';

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (h, to, f) => hex(rgb(h).map((a, i) => a + (to[i] - a) * f));
const tint = (h, f = 0.72) => mix(h, [255, 255, 255], f);
const shade = (h, f = 0.35) => mix(h, [0, 0, 0], f);
function lum(h) {
  const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = rgb(h).map(ch);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const inkOn = (bg) => (lum(bg) > 0.22 ? '#1e2326' : '#f4f6f5');

/** Park–Miller, seeded from the titles. */
function seeded(text) {
  let s = 1;
  for (const ch of text) s = (s * 31 + ch.codePointAt(0)) % 2147483647;
  s ||= 20261205;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Spine designs with no two neighbours alike. */
export function pickDesigns(count, rnd) {
  const picks = [];
  for (let i = 0; i < count; i++) {
    const choices = DESIGNS.filter((d) => d !== picks[i - 1]);
    picks.push(choices[Math.floor(rnd() * choices.length)]);
  }
  return picks;
}

function span(styles, text) {
  const s = el('span', null, text);
  Object.assign(s.style, styles);
  return s;
}
const mono = (text, color, pos) => span({ position: 'absolute', left: '0', right: '0', ...pos, textAlign: 'center', font: "500 11px/1 'Geist Mono', monospace", letterSpacing: '.02em', color }, String(text));
const rule = (pos, color, h = 1, inset = 0) => span({ position: 'absolute', left: `${inset}px`, right: `${inset}px`, ...pos, height: `${h}px`, background: color });
const title = (name, color, extra = {}) => span({ writingMode: 'vertical-rl', transform: 'rotate(180deg)', font: '500 11px/1.1 Geist, sans-serif', letterSpacing: '.01em', whiteSpace: 'nowrap', color, ...extra }, name);

function book(b, design, maxCommits, jitter) {
  const col = LANG_COLOR[b.language] || OTHER;
  const code = codeOf(b.language);
  const li = el('li', 'book');
  const w = Math.round(22 + 46 * (b.commits / Math.max(1, maxCommits)));
  const h = Math.round(Math.min(320, Math.max(156, b.name.length * 6.4 + 64)) + jitter);
  Object.assign(li.style, { width: `${w}px`, height: `${h}px` });
  const shipped = b.shippedOn ? `, shipped ${b.shippedOn}` : '';
  li.title = `${b.name}: ${b.commits} commits, ${b.language || 'language unknown'}${shipped}`;
  const s = li.style;

  if (design === 'cloth') {
    const bg = tint(col, 0.62); const ink = inkOn(bg);
    Object.assign(s, { background: `${ROUND},${WEAVE},${bg}`, border: `1px solid ${shade(col, 0.15)}`, borderRadius: '3px 3px 0 0' });
    li.append(mono(b.commits, ink, { top: '7px' }), rule({ top: '20px' }, col, 3), rule({ top: '25px' }, col),
      title(b.name, ink), rule({ bottom: '25px' }, col), rule({ bottom: '20px' }, col, 3), mono(code, ink, { bottom: '7px' }));
  } else if (design === 'leather') {
    Object.assign(s, { background: `${ROUND},${shade(col, 0.42)}`, border: `1px solid ${shade(col, 0.6)}`, borderRadius: '4px 4px 0 0' });
    li.append(mono(b.commits, GILT, { top: '6px' }));
    for (let i = 0; i < 3; i++) li.append(rule({ top: `${18 + i * 10}px` }, tint(col, 0.25), 3), rule({ top: `${21 + i * 10}px` }, 'rgb(0 0 0 / .35)'));
    li.append(rule({ top: '50px' }, GILT, 1, 3), title(b.name, GILT, { fontWeight: '600', letterSpacing: '.06em', marginTop: '34px' }),
      rule({ bottom: '22px' }, GILT, 1, 3), mono(code, GILT, { bottom: '8px' }));
  } else if (design === 'label') {
    const ink = inkOn(col);
    Object.assign(s, { background: `${ROUND},${WEAVE},${col}`, border: `1px solid ${shade(col, 0.35)}` });
    const label = span({ display: 'flex', background: '#fbfaf6', border: `1px solid ${shade(col, 0.45)}`, outline: '1px solid #fbfaf6', outlineOffset: '1px',
      boxShadow: `inset 0 0 0 2px #fbfaf6,inset 0 0 0 3px ${shade(col, 0.3)}`, padding: '8px 3px', maxHeight: `${h - 56}px` });
    label.append(title(b.name, '#1e2326'));
    li.append(mono(b.commits, ink, { top: '7px' }), label, mono(code, ink, { bottom: '8px' }));
  } else if (design === 'jacket') {
    const ink = inkOn(col);
    Object.assign(s, { background: `${ROUND},linear-gradient(${col} 0 34px,${tint(col, 0.84)} 34px calc(100% - 22px),${col} calc(100% - 22px))`, border: `1px solid ${shade(col, 0.2)}` });
    li.append(mono(b.commits, ink, { top: '10px' }), rule({ top: '36px' }, col, 1, 3), title(b.name, '#1e2326', { marginTop: '12px' }), mono(code, ink, { bottom: '7px' }));
  } else {
    const stock = mix(tint(col, 0.9), [245, 240, 226], 0.5);
    Object.assign(s, { background: `${ROUND},${stock}`, border: `1px solid ${tint(col, 0.3)}`, boxShadow: `inset 4px 0 0 ${col}` });
    const foot = span({ position: 'absolute', left: '4px', right: '0', bottom: '0', height: '22px', background: col, display: 'flex', alignItems: 'center', justifyContent: 'center',
      font: "600 11px/1 'Geist Mono', monospace", color: inkOn(col) }, code);
    li.append(mono(b.commits, shade(col, 0.25), { top: '7px', paddingLeft: '4px' }), title(b.name, '#1e2326', { marginLeft: '4px', marginBottom: '12px' }), foot);
  }
  li.style.borderBottom = '0';
  return li;
}

function bookend() {
  const li = el('li', 'bookend');
  li.setAttribute('aria-hidden', 'true');
  return li;
}

/** Fill the shelf, its language legend and the ship-date line. */
export function renderShelf({ shelf: host, legend, note }, books) {
  const groups = new Map();
  for (const b of books) groups.set(b.language, (groups.get(b.language) || 0) + b.commits);
  const order = [...groups.keys()].sort((a, b) => groups.get(b) - groups.get(a));
  const sorted = [...books].sort((a, b) => order.indexOf(a.language) - order.indexOf(b.language) || b.commits - a.commits);
  const rnd = seeded(sorted.map((b) => b.name).join('|'));
  const designs = pickDesigns(sorted.length, rnd);
  const max = Math.max(1, ...sorted.map((b) => b.commits));

  host.replaceChildren(bookend(), ...sorted.map((b, i) => book(b, designs[i], max, Math.floor(rnd() * 14))), bookend());

  legend.replaceChildren(...order.map((lang) => {
    const item = el('span', 'legend-item');
    const dot = el('span', 'legend-dot');
    dot.style.background = LANG_COLOR[lang] || OTHER;
    item.append(dot, lang || 'Unknown');
    return item;
  }));

  const dated = sorted.filter((b) => b.shippedOn).sort((a, b) => b.shippedOn.localeCompare(a.shippedOn));
  note.textContent = dated.length
    ? `Latest shipped: ${dated[0].name}, ${new Date(`${dated[0].shippedOn}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}.`
    : 'No ship dates recorded yet.';
}
