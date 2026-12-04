// Roadmap parsing (SPECS 7.1). Line-based: headings and checkbox items, with
// lines inside fenced code blocks ignored.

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
