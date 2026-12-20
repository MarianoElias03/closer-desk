import { json, error } from '@sveltejs/kit';
import { thread, send } from '$lib/server/instagram.js';

// one conversation (?peer=<Instagram id>, only ever from your own stored conversations)
export function GET({ url, locals }) {
  const t = thread(url.searchParams.get('peer') || '', locals.offer?.id, { markRead: url.searchParams.get('read') !== '0' });
  if (!t) error(404, 'Conversation not found');
  return json(t);
}
// send a reply: { peer, text }
export async function POST({ request }) {
  const { peer, text } = await request.json().catch(() => ({}));
  try {
    return json(await send(String(peer || ''), text));
  } catch (e) {
    error(400, e.message);
  }
}
