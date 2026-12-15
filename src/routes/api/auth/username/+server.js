import { json } from '@sveltejs/kit';
import { allow } from '$lib/server/auth.js';
import { clientIp } from '$lib/server/authFlow.js';
import { usernameFree } from '$lib/server/identity.js';

// is a username free? ?u=name (open, for the sign-up form; the signed-in person's own name counts as free)
export function GET(event) {
  if (!allow(`uname:${clientIp(event)}`, 120, 10 * 60e3)) return json({ ok: false, why: 'Too many checks. Try again in a few minutes.' }, { status: 429 });
  return json(usernameFree(event.url.searchParams.get('u') || '', event.locals.user?.id ?? null));
}
