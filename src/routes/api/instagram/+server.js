import { json, error } from '@sveltejs/kit';
import { igStatus, threads, importRecent, disconnect, unreadCount } from '$lib/server/instagram.js';

// the Inbox list (polled while the Inbox is open)
export function GET({ locals }) {
  const status = igStatus();
  return json({ status, threads: status.connected ? threads(locals.offer?.id) : [], unread: unreadCount() });
}
// { action: 'refresh' } pulls recent conversations from Instagram
export async function POST({ request }) {
  const { action } = await request.json().catch(() => ({}));
  if (action !== 'refresh') error(400, 'Unknown action');
  try {
    return json(await importRecent());
  } catch (e) {
    error(400, e.message);
  }
}
// disconnect: the token and every stored message go
export function DELETE() {
  disconnect();
  return json({ ok: true });
}
