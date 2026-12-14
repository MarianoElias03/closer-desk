import { json, error } from '@sveltejs/kit';
import { createInvitedUser, startSession, COOKIE, cookieOpts } from '$lib/server/auth.js';
// Make an account from an invite link (single use, expires after 7 days), and sign in.
export async function POST({ request, cookies, url }) {
  const b = await request.json().catch(() => ({}));
  let id;
  try {
    id = createInvitedUser(b.invite, b.username, b.password, b.name);
  } catch (e) {
    error(400, e.message);
  }
  const token = startSession(id, String(b.device || request.headers.get('user-agent') || 'Browser').slice(0, 80));
  cookies.set(COOKIE, token, cookieOpts(url, request));
  return json({ token, username: String(b.username).trim() });
}
