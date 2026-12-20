import { json, error } from '@sveltejs/kit';
import { igStatus, threads, importRecent, disconnect, unreadCount, igAccountFor, assignAccount } from '$lib/server/instagram.js';

// the Inbox list for the open offer's Instagram account (polled while the Inbox is open)
export function GET({ locals }) {
  const o = locals.offer?.id;
  const status = igStatus(o);
  return json({ status, threads: status.connected ? threads(o) : [], unread: unreadCount(o) });
}
// { action: 'refresh' }: pull recent conversations for the open offer's account
// { action: 'assign', igId, offerId }: put an account on an offer (null: every offer without its own)
export async function POST({ request, locals }) {
  const b = await request.json().catch(() => ({}));
  try {
    if (b.action === 'refresh') return json(await importRecent(igAccountFor(locals.offer?.id)));
    if (b.action === 'assign') {
      assignAccount(b.igId, b.offerId);
      return json({ status: igStatus(locals.offer?.id) });
    }
  } catch (e) {
    error(400, e.message);
  }
  error(400, 'Unknown action');
}
// disconnect one account: ?ig=<id>; its conversations and automations go
export function DELETE({ url, locals }) {
  disconnect(url.searchParams.get('ig') || igAccountFor(locals.offer?.id)?.ig_id);
  return json({ ok: true });
}
