import { json, error } from '@sveltejs/kit';
import { smsThread, sendSms } from '$lib/server/phone/index.js';

// one conversation: ?peer=+614...
export function GET({ url }) {
  const t = smsThread(url.searchParams.get('peer') || '', { markRead: url.searchParams.get('read') !== '0' });
  if (!t) error(400, 'That phone number doesn’t look right');
  return json(t);
}
// send: { to, text }
export async function POST({ request }) {
  const { to, text } = await request.json().catch(() => ({}));
  try {
    return json(await sendSms(to, text));
  } catch (e) {
    error(400, e.message);
  }
}
