import { json, error } from '@sveltejs/kit';
import { newShareLink, stopShareLink, setViewer, removeUser } from '$lib/server/sharedOffers.js';

// the owner shares their offer (the guard has checked it's yours):
// { action: 'link' } -> { link }, 'stop', 'viewer' { username, on }, 'remove' { userId }
export async function POST({ params, request, url, locals }) {
  const b = await request.json().catch(() => ({}));
  const me = locals.dataUserId;
  try {
    if (b.action === 'link') {
      const base = (process.env.APP_URL || process.env.ORIGIN || url.origin).replace(/\/$/, '');
      return json({ link: `${base}/offers/join?t=${newShareLink(me, params.id)}` });
    }
    if (b.action === 'stop') return json((stopShareLink(me, params.id), { ok: true }));
    if (b.action === 'viewer') return json((setViewer(me, params.id, b.username, !!b.on), { ok: true }));
    if (b.action === 'remove') return json((removeUser(me, params.id, b.userId), { ok: true }));
  } catch (e) {
    error(400, e.message);
  }
  error(400, 'Unknown action');
}
