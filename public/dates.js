// Calendar-date helpers for the page (SPECS 3.3: YYYY-MM-DD, local, no
// timezone conversion). Arithmetic in UTC so DST never shifts a day.

const toUTC = (iso) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

/** Whole days from a to b (b - a). */
export function daysBetween(a, b) {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000);
}

/** "in 23 days", "tomorrow", "today", "overdue by 4 days" (SPECS 6.1). */
export function dueText(date, today) {
  const d = daysBetween(today, date);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d > 1) return `in ${d} days`;
  return `overdue by ${-d} ${d === -1 ? 'day' : 'days'}`;
}

/** "Fri, Jan 15, 2027" in the user's locale. */
export function longDate(iso) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}
