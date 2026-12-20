import { currentUser, getSettings, setSetting, callsRange, closeRange } from './db.js';
import { dayKey } from '../time.js';
import { igAccountFor, metaApi } from './instagram.js';

/**
 * Meta ad performance next to your sales numbers. It reads (never changes) the ad account shared when
 * Instagram was connected with Unified login: spend, reach, clicks and results per campaign, then lines
 * them up with Closer Desk's bookings, shows, closes and cash for the same days.
 */
export const adsAvailable = (offerId) => igAccountFor(offerId)?.mode === 'fb';

const cache = new Map(); // `${user}|${key}` -> { at, value }
async function cached(key, ms, fn) {
  const k = `${currentUser()}|${key}`;
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < ms) return hit.value;
  const value = await fn();
  cache.set(k, { at: Date.now(), value });
  return value;
}

/** The ad accounts the open offer's Instagram connection can read. */
export function adAccounts(offerId) {
  return cached(`accounts|${igAccountFor(offerId)?.ig_id}`, 10 * 60e3, async () => {
    const fields = { fields: 'id,name,currency,account_status', limit: '50' };
    let r = await metaApi(offerId, 'GET', '/me/assigned_ad_accounts', fields).catch(() => null);
    if (!r?.data?.length) r = await metaApi(offerId, 'GET', '/me/adaccounts', fields).catch(() => ({ data: [] }));
    return (r.data || []).map((a) => ({ id: String(a.id).startsWith('act_') ? String(a.id) : `act_${a.id}`, name: a.name || a.id, currency: a.currency || 'AUD', active: a.account_status === 1 || a.account_status == null }));
  });
}

export async function chosenAccount(offerId) {
  const list = await adAccounts(offerId);
  const want = getSettings()[`ads.account.${offerId}`] || getSettings()['ads.account'];
  return list.find((a) => a.id === want) || list.find((a) => a.active) || list[0] || null;
}
export const chooseAccount = (offerId, id) => setSetting(`ads.account.${offerId}`, String(id || ''));

// what counts as a "result" (whichever the campaign optimises for)
const LEAD_ACTIONS = ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead'];
const MSG_ACTIONS = ['onsite_conversion.messaging_conversation_started_7d'];
const sumActions = (actions, types) => (actions || []).filter((a) => types.includes(a.action_type)).reduce((n, a) => n + (Number(a.value) || 0), 0);

function shape(r) {
  return {
    spend: Number(r.spend) || 0,
    impressions: Number(r.impressions) || 0,
    reach: Number(r.reach) || 0,
    clicks: Number(r.clicks) || 0,
    leads: sumActions(r.actions, LEAD_ACTIONS),
    messages: sumActions(r.actions, MSG_ACTIONS)
  };
}

/** Spend and results for an account over days from..to (inclusive): totals, per campaign and per day. */
export function insights(offerId, accountId, from, to) {
  return cached(`ins|${accountId}|${from}|${to}`, 10 * 60e3, async () => {
    const base = { time_range: JSON.stringify({ since: from, until: to }), fields: 'campaign_id,campaign_name,spend,impressions,reach,clicks,actions', limit: '200' };
    const [camps, days] = await Promise.all([
      metaApi(offerId, 'GET', `/${accountId}/insights`, { ...base, level: 'campaign' }),
      metaApi(offerId, 'GET', `/${accountId}/insights`, { ...base, level: 'account', time_increment: '1', fields: 'spend,impressions,clicks,actions' })
    ]);
    const campaigns = (camps.data || []).map((r) => ({ id: r.campaign_id, name: r.campaign_name, ...shape(r) })).sort((a, b) => b.spend - a.spend);
    const daily = (days.data || []).map((r) => ({ date: r.date_start, ...shape(r) }));
    const total = campaigns.reduce(
      (t, c) => {
        for (const k of Object.keys(t)) t[k] += c[k];
        return t;
      },
      { spend: 0, impressions: 0, reach: 0, clicks: 0, leads: 0, messages: 0 }
    );
    return { total, campaigns, daily };
  });
}

/** Closer Desk's own numbers for an offer over days from..to: booked calls, shows, closes, cash. */
export function salesNumbers(offerId, from, to) {
  const tz = getSettings().timezone;
  const calls = callsRange(offerId, new Date(Date.parse(from) - 864e5).toISOString(), new Date(Date.parse(to) + 2 * 864e5).toISOString()).filter(
    (c) => c.status !== 'cancelled' && dayKey(c.start, tz) >= from && dayKey(c.start, tz) <= to
  );
  const days = closeRange(offerId, from, to);
  return {
    booked: calls.length,
    shows: calls.filter((c) => c.outcome && !['pending', 'no_show'].includes(c.outcome)).length,
    closes: days.reduce((n, d) => n + (d.closed || 0), 0),
    cash: days.reduce((n, d) => n + (Number(d.cash) || 0), 0)
  };
}
