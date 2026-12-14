import { json, error } from '@sveltejs/kit';
import { createAccount, startSession, allow, COOKIE, cookieOpts } from '$lib/server/auth.js';
import { clientIp, humanCheck, sendCode } from '$lib/server/authFlow.js';
import { logError } from '$lib/server/admin.js';

// Make an account (open sign-up, or with an invite link), sign in, and email the code that confirms it.
export async function POST(event) {
  const { request, cookies, url } = event;
  const b = await request.json().catch(() => ({}));
  const ip = clientIp(event);
  if (!allow(`signup:${ip}`, 10, 3600e3)) error(429, 'Too many sign-ups from here. Try again in an hour.');
  if (!b.terms) error(400, 'Tick the box to agree to the terms and privacy policy');
  if (!(await humanCheck(b.turnstile, ip))) error(400, "We couldn't check you're a person. Reload the page and try again.");
  let id;
  try {
    id = createAccount({ name: b.name, email: b.email, password: b.password, invite: b.invite || null });
  } catch (e) {
    error(400, e.message);
  }
  const token = startSession(id, String(b.device || request.headers.get('user-agent') || 'Browser').slice(0, 80));
  cookies.set(COOKIE, token, cookieOpts(url, request));
  let sentTo = null;
  try {
    sentTo = await sendCode(id);
  } catch (e) {
    logError(e, { userId: id, path: '/api/auth/signup (code email)' });
  }
  return json({ token, needsVerify: true, sentTo });
}
