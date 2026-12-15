import { json, error } from '@sveltejs/kit';
import { addSharedOffer } from '$lib/server/sharedOffers.js';
import { openOffer, asUser } from '$lib/server/db.js';
import { rememberOffer } from '$lib/server/offerCookie.js';

// add a shared offer to your account: { token }. Always your own account (never "view as").
export async function POST({ request, locals, cookies }) {
  const b = await request.json().catch(() => ({}));
  if (locals.user.viewAs) error(400, 'Stop "view as" first');
  try {
    const id = addSharedOffer(locals.user.id, b.token);
    asUser(locals.user.id, () => openOffer(id));
    rememberOffer(cookies, id);
    return json({ id });
  } catch (e) {
    error(400, e.message);
  }
}
