// Calendar dates as YYYY-MM-DD strings (SPECS 3.3): local, no time, no
// timezone conversion. Arithmetic runs in UTC on purpose, so a DST change
// can never turn "add one day" into 23 or 25 hours.

const p2 = (n) => String(n).padStart(2, '0');

/** Today's local calendar date. */
export function localToday(now = new Date()) {
  return `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`;
}

const toUTC = (iso) => new Date(`${iso}T00:00:00Z`);
const fromUTC = (d) => d.toISOString().slice(0, 10);

export function isISODate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUTC(toUTC(s)) === s;
}

export function addDays(iso, n) {
  const d = toUTC(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUTC(d);
}

/** 0 = Monday … 6 = Sunday. */
export function weekday(iso) {
  return (toUTC(iso).getUTCDay() + 6) % 7;
}

/** The Monday of the ISO week containing `iso`. */
export function mondayOf(iso) {
  return addDays(iso, -weekday(iso));
}
