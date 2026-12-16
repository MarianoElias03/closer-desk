import { sdrRange, monthMeta, getSettings } from '$lib/server/db.js';
import { dayKey } from '$lib/time.js';
import { periodFrom } from '$lib/period.js';

// Dialling for a day, week, month or year, and the period it's compared with
export function load({ url, locals }) {
  const o = locals.offer.id;
  const tz = getSettings().timezone;
  const today = dayKey(Date.now(), tz);
  const period = periodFrom(url.searchParams, today);
  // a typed-in "days worked" belongs to a whole month
  const meta = period.month ? monthMeta(o, period.month) : { sdr: null };
  return {
    today,
    period,
    days: sdrRange(o, period.from, period.to),
    prevDays: period.cmp ? sdrRange(o, period.cmp.from, period.cmp.to) : [],
    meta,
    prevMeta: period.cmp && period.kind === 'month' && period.vs === 'prev' ? monthMeta(o, period.cmp.from.slice(0, 7)) : { sdr: null }
  };
}
