import { json, error } from '@sveltejs/kit';
import { confirmEmailCode } from '$lib/server/auth.js';
import { sendCode } from '$lib/server/authFlow.js';

// { code }: confirm the email with the code we sent. { resend: true }: send a new code.
export async function POST({ request, locals }) {
  if (!locals.user) error(401, 'Sign in first');
  const b = await request.json().catch(() => ({}));
  try {
    if (b.resend) return json({ sentTo: await sendCode(locals.user.id) });
    return json({ email: confirmEmailCode(locals.user.id, b.code) });
  } catch (e) {
    error(400, e.message);
  }
}
