import { dmRange, dmDay, dmLeads, monthMeta, getSettings } from '$lib/server/db.js';
import { dayKey } from '$lib/time.js';
import { periodFrom } from '$lib/period.js';
export function load({ url, locals }) {
  const o = locals.offer.id;
  const tz = getSettings().timezone;
  const today = dayKey(Date.now(), tz);
  const period = periodFrom(url.searchParams, today);
  return {
    today,
    period,
    dmToday: dmDay(o, today),
    leads: dmLeads(o),
    days: dmRange(o, period.from, period.to),
    prevDays: period.cmp ? dmRange(o, period.cmp.from, period.cmp.to) : [],
    // a typed-in "days worked" belongs to a whole month
    meta: period.month ? monthMeta(o, period.month) : { dm: null },
    prevMeta: period.cmp && period.kind === 'month' && period.vs === 'prev' ? monthMeta(o, period.cmp.from.slice(0, 7)) : { dm: null }
  };
}
