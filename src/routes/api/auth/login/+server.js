import { json, error } from '@sveltejs/kit';
import { checkLogin, startSession, allow, COOKIE, cookieOpts } from '$lib/server/auth.js';
import { clientIp } from '$lib/server/authFlow.js';
// Sign in. Sets the session cookie, and also returns the token for the Android app.
export async function POST(event) {
  const { request, cookies, url } = event;
  const b = await request.json().catch(() => ({}));
  if (!allow(`login:${clientIp(event)}`, 30, 15 * 60e3)) error(429, 'Too many sign-in tries from here. Wait 15 minutes.');
  let user;
  try {
    user = checkLogin(b.username, b.password);
  } catch (e) {
    error(401, e.message);
  }
  const device = String(b.device || request.headers.get('user-agent') || 'Browser').slice(0, 80);
  const token = startSession(user.id, device);
  cookies.set(COOKIE, token, cookieOpts(url, request));
  return json({ token, username: user.username });
}
