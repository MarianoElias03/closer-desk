import { json, error } from '@sveltejs/kit';
import { publicKey, saveSub, removeSub, hasSub } from '$lib/server/push.js';

// GET ?endpoint=: the key browsers subscribe with, and whether this browser already is
export function GET({ url }) {
  const ep = url.searchParams.get('endpoint');
  return json({ key: publicKey(), subscribed: ep ? hasSub(ep) : false });
}
// POST { subscription, device }: this browser wants notifications
export async function POST({ request, locals }) {
  const b = await request.json().catch(() => ({}));
  try {
    saveSub(b.subscription, locals.user?.id, b.device);
  } catch (e) {
    error(400, e.message);
  }
  return json({ ok: true });
}
// DELETE { endpoint }: stop sending to this browser
export async function DELETE({ request }) {
  const b = await request.json().catch(() => ({}));
  removeSub(b.endpoint);
  return json({ ok: true });
}
