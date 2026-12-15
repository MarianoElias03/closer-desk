import { json } from '@sveltejs/kit';
import { setSetting } from '$lib/server/db.js';

// Your notification choices: { reviewEmail: true|false } (an email when someone reviews one of your calls)
export async function PUT({ request }) {
  const b = await request.json().catch(() => ({}));
  if ('reviewEmail' in b) setSetting('notify.reviewEmail', b.reviewEmail ? '1' : '0');
  return json({ ok: true });
}
