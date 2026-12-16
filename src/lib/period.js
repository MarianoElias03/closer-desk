// The period a report shows (a day, a week, a month or a year) and what it's compared with: the
// period before it, the same period last year, or nothing. Read from the address:
//   ?p=day|week|month|year   &d=YYYY-MM-DD (any day in the period)   &vs=prev|year|none
// Older links with ?m=YYYY-MM still open that month.
import { addDays, weekStart, monthBounds, shiftMonth } from './time.js';

export const KINDS = [
  ['day', 'Day'],
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year']
];
export const VS = ['prev', 'year', 'none'];

const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

/** First and last day (YYYY-MM-DD) of the period holding `anchor`. */
export function bounds(kind, anchor) {
  if (kind === 'day') return { from: anchor, to: anchor };
  if (kind === 'week') {
    const from = weekStart(anchor);
    return { from, to: addDays(from, 6) };
  }
  if (kind === 'year') return { from: `${anchor.slice(0, 4)}-01-01`, to: `${anchor.slice(0, 4)}-12-31` };
  const { first, last } = monthBounds(anchor.slice(0, 7));
  return { from: first, to: last };
}

/** A day in the period n steps away. */
export function shift(kind, anchor, n) {
  if (kind === 'day') return addDays(anchor, n);
  if (kind === 'week') return addDays(anchor, 7 * n);
  if (kind === 'year') return `${Number(anchor.slice(0, 4)) + n}-01-01`;
  return `${shiftMonth(anchor.slice(0, 7), n)}-01`;
}

/** The same period a year earlier (a week keeps its weekdays: 52 weeks back). */
function lastYear(kind, anchor) {
  if (kind === 'week' || kind === 'day') return addDays(anchor, kind === 'week' ? -364 : -365);
  return `${Number(anchor.slice(0, 4)) - 1}${anchor.slice(4)}`;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dm = (d) => `${Number(d.slice(8))} ${MON[Number(d.slice(5, 7)) - 1]}`;
const wd = (d) => WD[new Date(d + 'T00:00:00Z').getUTCDay()];

/** "Today", "Yesterday", "Mon 14 Dec 2026", "14 to 20 Dec 2026", "December 2026", "2026" */
export function label(kind, from, to, today) {
  if (kind === 'day') return from === today ? 'Today' : from === addDays(today, -1) ? 'Yesterday' : `${wd(from)} ${dm(from)} ${from.slice(0, 4)}`;
  if (kind === 'week') {
    if (from <= today && today <= to) return 'This week';
    return from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))} to ${dm(to)} ${to.slice(0, 4)}` : `${dm(from)} to ${dm(to)} ${to.slice(0, 4)}`;
  }
  if (kind === 'year') return from.slice(0, 4);
  return `${MONTH[Number(from.slice(5, 7)) - 1]} ${from.slice(0, 4)}`;
}
const NOUN = { day: 'day', week: 'week', month: 'month', year: 'year' };
/** What a change is measured against, for "+3 on …" */
export function vsWords(kind, vs) {
  if (vs === 'year') return kind === 'year' ? 'the year before' : `this ${NOUN[kind]} last year`;
  return kind === 'day' ? 'the day before' : `last ${NOUN[kind]}`;
}

/**
 * The period from a page's address (URLSearchParams) and today's date:
 * { kind, anchor, from, to, label, vs, cmp: { from, to, label, words } | null, prev, next, isCurrent }
 */
export function periodFrom(sp, today) {
  let kind = sp.get('p');
  if (!KINDS.some(([k]) => k === kind)) kind = 'month';
  const m = sp.get('m');
  const anchor = isDay(sp.get('d')) ? sp.get('d') : /^\d{4}-\d{2}$/.test(m || '') ? `${m}-01` : today;
  const vs = VS.includes(sp.get('vs')) ? sp.get('vs') : 'prev';
  const { from, to } = bounds(kind, anchor);
  let cmp = null;
  if (vs !== 'none') {
    const a = vs === 'year' ? lastYear(kind, anchor) : shift(kind, anchor, -1);
    const b = bounds(kind, a);
    cmp = { ...b, label: label(kind, b.from, b.to, today), words: vsWords(kind, vs) };
  }
  return { kind, anchor, from, to, label: label(kind, from, to, today), vs, cmp, prev: shift(kind, anchor, -1), next: shift(kind, anchor, 1), isCurrent: from <= today && today <= to, month: kind === 'month' ? from.slice(0, 7) : null };
}

/** The address for a period on a page (other choices kept). */
export const periodHref = (base, { kind, anchor, vs }) => `${base}?p=${kind}&d=${anchor}${vs && vs !== 'prev' ? `&vs=${vs}` : ''}`;

/** A change against the comparison, as a hint: rates in points, counts as numbers, money in dollars. */
export function change(cur, prev, words, as = 'count', money = (n) => `$${Math.round(n).toLocaleString('en-AU')}`) {
  if (cur == null || prev == null || !words) return null;
  const d = cur - prev;
  if (Math.abs(d) < (as === 'rate' ? 0.0005 : 0.005)) return `Same as ${words}`;
  if (as === 'rate') return `${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)} pts on ${words}`;
  if (as === 'money') return `${d >= 0 ? '+' : '−'}${money(Math.abs(d))} on ${words}`;
  const r = Math.round(d * 100) / 100;
  return `${r >= 0 ? '+' : ''}${r} on ${words}`;
}

/**
 * The chart's bars for a period: one per day (a year: one per month). rows: [{ date, ...counts }].
 * Returns [{ date, label, title, values }] for DayChart.
 */
export function chartRows(period, rows, keys) {
  const add = (into, r) => {
    for (const k of keys) into[k] = (into[k] || 0) + (Number(r?.[k]) || 0);
  };
  if (period.kind === 'year') {
    const y = period.from.slice(0, 4);
    return Array.from({ length: 12 }, (_, i) => {
      const m = `${y}-${String(i + 1).padStart(2, '0')}`;
      const values = {};
      for (const r of rows) if (r.date.startsWith(m)) add(values, r);
      return { date: `${m}-01`, label: MON[i].slice(0, 1), title: `${MONTH[i]} ${y}`, values };
    });
  }
  const by = Object.fromEntries(rows.map((r) => [r.date, r]));
  const out = [];
  for (let d = period.from; d <= period.to; d = addDays(d, 1)) {
    const values = {};
    if (by[d]) add(values, by[d]);
    out.push({ date: d, label: period.kind === 'week' ? wd(d) : String(Number(d.slice(8))), values });
  }
  return out;
}
