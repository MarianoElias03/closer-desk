import { json, error } from '@sveltejs/kit';
import { setIdentity } from '$lib/server/identity.js';
import { createOffer, openOffer } from '$lib/server/db.js';
import { rememberOffer } from '$lib/server/offerCookie.js';

// The welcome steps: { action: 'identity', first, last, username } then { action: 'offer', name, industry, roles }.
// Always your own account (never "view as").
export async function POST({ request, locals, cookies }) {
  const b = await request.json().catch(() => ({}));
  try {
    if (b.action === 'identity') return json({ identity: setIdentity(locals.user.id, b) });
    if (b.action === 'offer') {
      if (locals.user.viewAs) throw new Error('Stop "view as" first');
      const roles = (Array.isArray(b.roles) ? b.roles : []).filter((r) => ['dm', 'sdr', 'closing'].includes(r));
      if (!roles.length) throw new Error('Pick at least one: DM setting, dialling or closing');
      const o = createOffer({ name: b.name, industry: b.industry || '', roles });
      openOffer(o.id);
      rememberOffer(cookies, o.id);
      return json({ offer: { id: o.id, name: o.name } });
    }
  } catch (e) {
    error(400, e.message);
  }
  error(400, 'Unknown action');
}
