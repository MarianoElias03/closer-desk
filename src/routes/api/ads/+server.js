import { json, error } from '@sveltejs/kit';
import { adAccounts, chooseAccount } from '$lib/server/metaAds.js';

// pick which ad account the Ads report reads: { account: 'act_123' }
export async function POST({ request, locals }) {
  const { account } = await request.json().catch(() => ({}));
  if (!(await adAccounts(locals.offer.id)).some((a) => a.id === account)) error(400, 'That ad account isn’t shared with Closer Desk');
  chooseAccount(locals.offer.id, account);
  return json({ ok: true });
}
