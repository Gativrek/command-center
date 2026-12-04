// Roadmap parsing (SPECS 7.1) and tick history from git (7.2). Parsing is
// line-based: headings and checkbox items, with lines inside fenced code
// blocks ignored.

import { git } from './git.js';
import { readDoc, DocPathError } from './docs.js';

const HEADING = /^(#{1,6})\s+(.*)$/;
const ITEM = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/;
const FENCE = /^\s{0,3}(```|~~~)/;
const CLOSED = /\b(?:CLOSED|DONE)\s+(\d{4}-\d{2}-\d{2})\b/i;

/** Heading text without the closed marker and trailing dashes or spaces. */
function cleanTitle(text) {
  return text.replace(CLOSED, '').replace(/[\s\-–—]+$/u, '').trim();
}

export const phaseKey = (title) => title.toLowerCase().replace(/\s+/g, ' ').trim();

/** done when closed or every item checked; active when some are; else pending. */
export function phaseStatus(phase) {
  const checked = phase.items.filter((i) => i.checked).length;
  if (phase.closedAt || (phase.items.length && checked === phase.items.length)) return 'done';
  return checked ? 'active' : 'pending';
}

/**
 * Phases in file order:
 * { key, title, group, items: [{ text, checked, line }], closedAt, status, level, line }
 */
export function parse(text) {
  const headings = [];
  let fenced = false;
  let current = null;
  String(text).split(/\r?\n/).forEach((raw, i) => {
    if (FENCE.test(raw)) {
      fenced = !fenced;
      return;
    }
    if (fenced) return;
    const h = HEADING.exec(raw);
    if (h) {
      const headingText = h[2].replace(/\s+#+\s*$/, '').trim();   // optional closing #s
      const closed = CLOSED.exec(headingText);
      current = { level: h[1].length, text: headingText, line: i + 1, closedAt: closed ? closed[1] : null, items: [] };
      headings.push(current);
      return;
    }
    const item = ITEM.exec(raw);
    if (item && current) current.items.push({ text: item[2].trim(), checked: item[1] !== ' ', line: i + 1 });
  });

  const isPhase = (h) => h.items.length > 0 || h.closedAt !== null;
  const phases = [];
  headings.forEach((h, idx) => {
    if (!isPhase(h)) return;
    // Group: nearest ancestor heading that is not a phase; a level-1 heading is the title, never a group.
    let group = null;
    let level = h.level;
    for (let j = idx - 1; j >= 0 && level > 1; j--) {
      const a = headings[j];
      if (a.level >= level) continue;
      level = a.level;
      if (!isPhase(a) && a.level > 1) {
        group = cleanTitle(a.text);
        break;
      }
    }
    const title = cleanTitle(h.text);
    const phase = { key: phaseKey(title), title, group, items: h.items, closedAt: h.closedAt, level: h.level, line: h.line };
    phase.status = phaseStatus(phase);
    phases.push(phase);
  });
  return phases;
}

/* ── Tick history from git (SPECS 7.2) ──────────────────────────────────────── */

export const normalize = (text) => String(text).trim().replace(/\s+/g, ' ').toLowerCase();

/** Common-prefix length over the shorter text's length, on normalized texts. */
export function similarity(a, b) {
  const x = normalize(a);
  const y = normalize(b);
  const short = Math.min(x.length, y.length);
  if (!short) return x === y ? 1 : 0;
  let i = 0;
  while (i < short && x[i] === y[i]) i++;
  return i / short;
}

const MATCH = 0.6;

/** Index of the best match for `text` among `candidates` (exact first), or -1. */
function bestMatch(text, candidates, textOf = (c) => c.text) {
  const n = normalize(text);
  let exact = -1;
  for (let i = candidates.length - 1; i >= 0; i--) if (normalize(textOf(candidates[i])) === n) { exact = i; break; }
  if (exact >= 0) return exact;
  let best = -1;
  let score = MATCH;
  candidates.forEach((c, i) => {
    const s = similarity(text, textOf(c));
    if (s >= score) { best = i; score = s; }
  });
  return best;
}

export const HISTORY_FORMAT = '--format=%x1e%H%x1f%as';

/** git log -p output → commits oldest first: { sha, date, removed: [item], added: [item] }. */
export function parseHistoryLog(out) {
  const commits = [];
  for (const chunk of String(out || '').split('\x1e')) {
    const lines = chunk.split(/\r?\n/);
    const head = /^([0-9a-f]{7,})\x1f(\d{4}-\d{2}-\d{2})$/.exec(lines[0].trim());
    if (!head) continue;
    const c = { sha: head[1], date: head[2], removed: [], added: [] };
    for (const line of lines.slice(1)) {
      const sign = line[0];
      if (sign !== '-' && sign !== '+') continue;
      const m = ITEM.exec(line.slice(1));
      if (m) (sign === '-' ? c.removed : c.added).push({ text: m[2].trim(), checked: m[1] !== ' ' });
    }
    commits.push(c);
  }
  return commits.reverse();   // git lists newest first; --reverse does not mix with --follow
}

/**
 * Follow each item through the commits. Returns [{ text, date }]: every item
 * text git has seen, with the date of its latest tick (null if unticked).
 * Items are never dropped, so a commit that only removes lines (the file
 * leaving git) changes no tick.
 */
export function trackTicks(commits) {
  const known = [];   // { text, date }
  const find = (text) => bestMatch(text, known);
  for (const c of commits) {
    const removed = [...c.removed];
    for (const a of c.added) {
      const ri = bestMatch(a.text, removed);
      const r = ri >= 0 ? removed.splice(ri, 1)[0] : null;
      if (!r) {
        const k = a.checked ? find(a.text) : -1;
        // Added already done counts as a tick on this date.
        if (a.checked) {
          if (k >= 0) Object.assign(known[k], { text: a.text, date: c.date });
          else known.push({ text: a.text, date: c.date });
        } else if (find(a.text) < 0) known.push({ text: a.text, date: null });
        continue;
      }
      let k = find(r.text);
      if (k < 0) {
        known.push({ text: r.text, date: null });
        k = known.length - 1;
      }
      const item = known[k];
      item.text = a.text;
      if (!r.checked && a.checked) item.date = c.date;          // tick
      else if (r.checked && !a.checked) item.date = null;       // untick
      // checked → checked is a text edit: the tick date stays
    }
  }
  return known;
}

/**
 * Dates for the current phases. `known` is trackTicks output, or null when
 * there is no history. Adds item.date, phase.start, phase.end, phase.undated.
 */
export function datePhases(phases, known) {
  return phases.map((p) => {
    const items = p.items.map((i) => {
      if (!known || !i.checked) return { ...i, date: null };
      const k = bestMatch(i.text, known);
      return { ...i, date: k >= 0 ? known[k].date : null };
    });
    const dates = items.map((i) => i.date).filter(Boolean).sort();
    let start = dates[0] ?? null;
    let end = null;
    if (p.closedAt) end = p.closedAt;
    else if (p.status === 'done') end = dates.at(-1) ?? null;
    if (start && end && start > end) start = end;
    const undated = known !== null && !p.closedAt && p.status !== 'pending' && !dates.length;
    return { ...p, items, start, end, undated };
  });
}

/**
 * Tick history for `relPath` in `folder`: { head, known } or null when the
 * folder is not a repo, git has never seen the file, or git fails. `cache`
 * maps `folder::relPath::HEAD` to known (SPECS 3.6); hits skip the log.
 */
export async function readTickHistory(folder, relPath, { cache = {}, runGit = git } = {}) {
  const head = (await runGit(folder, ['rev-parse', '--verify', '-q', 'HEAD'])) || null;
  if (!head || !/^[0-9a-f]{7,}$/.test(head)) return { head: null, known: null, key: null };
  const key = `${folder}::${relPath}::${head}`;
  if (Object.hasOwn(cache, key)) return { head, known: cache[key], key, hit: true };
  const out = await runGit(folder, ['log', '--follow', '--no-color', '--unified=0', '-p', HISTORY_FORMAT, '--', relPath]);
  const commits = out == null ? null : parseHistoryLog(out);
  const known = commits && commits.length ? trackTicks(commits) : null;
  // A failed git call is not cached, so the next read tries again.
  return { head, known, key: out == null ? null : key, hit: false };
}

/**
 * A project's roadmap, ready for the page: { file, phases, history, error }.
 * history is 'git' or null (no history). `cache` is the roadmap-history cache
 * object; the returned `cache` holds this roadmap's entry for the current HEAD
 * and drops its entries for older ones.
 */
export async function loadRoadmap(folder, relPath, { cache = {}, runGit = git } = {}) {
  const base = { file: relPath || null, phases: null, history: null, error: null, cache };
  if (!folder || !relPath) return base;
  let doc;
  try {
    doc = await readDoc(folder, relPath);
  } catch (err) {
    if (err instanceof DocPathError || err.code === 'ENOENT') return { ...base, error: `${relPath} was not found in the project folder.` };
    throw err;
  }
  if (doc.tooLarge) return { ...base, error: `${relPath} is over 2 MB, too large to read.` };
  const h = await readTickHistory(folder, relPath, { cache, runGit });
  let next = cache;
  if (h.key && !h.hit) {
    const prefix = `${folder}::${relPath}::`;
    next = Object.fromEntries(Object.entries(cache).filter(([k]) => !k.startsWith(prefix)));
    next[h.key] = h.known;
  }
  return { ...base, phases: datePhases(parse(doc.text), h.known), history: h.known ? 'git' : null, cache: next };
}
