import { getSettings } from '$lib/server/db.js';
import { dayKey } from '$lib/time.js';
import { periodFrom } from '$lib/period.js';
import { adsAvailable, adAccounts, chosenAccount, insights, salesNumbers } from '$lib/server/metaAds.js';

// Ads: Meta ad spend and results for the period, next to this offer's bookings, shows, closes and cash.
export async function load({ url, locals }) {
  const today = dayKey(Date.now(), getSettings().timezone);
  const period = periodFrom(url.searchParams, today);
  if (!adsAvailable()) return { today, period, available: false };
  try {
    const [accounts, account] = await Promise.all([adAccounts(), chosenAccount()]);
    if (!account) return { today, period, available: true, accounts, account: null };
    const [cur, prev] = await Promise.all([insights(account.id, period.from, period.to), period.cmp ? insights(account.id, period.cmp.from, period.cmp.to) : null]);
    return {
      today,
      period,
      available: true,
      accounts,
      account,
      ads: cur,
      prevAds: prev?.total || null,
      sales: salesNumbers(locals.offer.id, period.from, period.to),
      prevSales: period.cmp ? salesNumbers(locals.offer.id, period.cmp.from, period.cmp.to) : null
    };
  } catch (e) {
    return { today, period, available: true, error: e.message };
  }
}
