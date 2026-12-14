import { json, error } from '@sveltejs/kit';
import { finishPasswordReset, startSession, allow, COOKIE, cookieOpts } from '$lib/server/auth.js';
import { clientIp } from '$lib/server/authFlow.js';

// Set a new password from the emailed link, then sign in on this device (every other one is signed out).
export async function POST(event) {
  const { request, cookies, url } = event;
  const b = await request.json().catch(() => ({}));
  if (!allow(`reset:${clientIp(event)}`, 20, 3600e3)) error(429, 'Too many tries. Try again in an hour.');
  let id;
  try {
    id = finishPasswordReset(b.token, b.password);
  } catch (e) {
    error(400, e.message);
  }
  const token = startSession(id, String(b.device || request.headers.get('user-agent') || 'Browser').slice(0, 80));
  cookies.set(COOKIE, token, cookieOpts(url, request));
  return json({ ok: true });
}
