import { json, error } from '@sveltejs/kit';
import { allow } from '$lib/server/auth.js';
import { clientIp, humanCheck, sendReset } from '$lib/server/authFlow.js';
import { logError } from '$lib/server/admin.js';

// "Forgot password": always answers the same, so it can't be used to find out who has an account.
export async function POST(event) {
  const b = await event.request.json().catch(() => ({}));
  const ip = clientIp(event);
  if (!allow(`forgot:${ip}`, 10, 3600e3)) error(429, 'Too many tries from here. Try again in an hour.');
  if (!(await humanCheck(b.turnstile, ip))) error(400, "We couldn't check you're a person. Reload the page and try again.");
  try {
    await sendReset(b.email, event);
  } catch (e) {
    logError(e, { path: '/api/auth/forgot' });
  }
  return json({ ok: true });
}
