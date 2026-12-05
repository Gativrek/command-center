// "Since you were last here" (SPECS 8.7): one line under the Overview title,
// from git since the app was last opened. Pure helpers; main runs the git calls.

const DAY = 86400000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "this morning" / "yesterday" / "Thursday" / "3 Nov", by local calendar days. */
export function sinceLabel(lastSeenISO, now = new Date()) {
  const then = new Date(lastSeenISO);
  const days = Math.round((startOfDay(now) - startOfDay(then)) / DAY);
  if (days <= 0) return then.getHours() < 12 ? 'this morning' : 'earlier today';
  if (days === 1) return 'yesterday';
  if (days < 7) return WEEKDAYS[then.getDay()];
  return `${then.getDate()} ${MONTHS[then.getMonth()]}`;
}

const n = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/**
 * The line, or null when nothing changed.
 * repos: [{ name, commits }]; ticks: [{ project, count }].
 */
export function sinceLine(lastSeenISO, { repos = [], ticks = [] }, now = new Date()) {
  if (!lastSeenISO) return null;
  const touched = repos.filter((r) => r.commits > 0);
  const commits = touched.reduce((s, r) => s + r.commits, 0);
  const ticked = ticks.filter((t) => t.count > 0);
  if (!commits && !ticked.length) return null;
  const parts = [];
  if (commits) parts.push(`${n(commits, 'commit')} in ${n(touched.length, 'repo')}.`);
  for (const t of ticked) parts.push(`${t.project} ticked ${n(t.count, 'roadmap item')}.`);
  const label = sinceLabel(lastSeenISO, now);
  return `Since ${label}: ${parts.join(' ')}`;
}
