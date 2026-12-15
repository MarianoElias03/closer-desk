import { json } from '@sveltejs/kit';
import { currentUser } from '$lib/server/db.js';
import { acknowledge } from '$lib/server/feedback.js';

// Acknowledge feedback on your calls: one call's ({ callId }) or all of it ({})
export async function POST({ request }) {
  const b = await request.json().catch(() => ({}));
  const me = currentUser();
  if (me == null) return json({ error: 'Sign in first' }, { status: 401 });
  acknowledge(me, b.callId ? String(b.callId) : null);
  return json({ ok: true });
}
