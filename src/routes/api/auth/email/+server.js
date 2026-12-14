import { json, error } from '@sveltejs/kit';
import { setPendingEmail } from '$lib/server/auth.js';
import { sendCode } from '$lib/server/authFlow.js';

// Settings: add or change your email. It's confirmed with a code (POST /api/auth/verify) before it counts.
export async function PUT({ request, locals }) {
  const b = await request.json().catch(() => ({}));
  try {
    setPendingEmail(locals.user.id, b.email);
    return json({ sentTo: await sendCode(locals.user.id) });
  } catch (e) {
    error(400, e.message);
  }
}
