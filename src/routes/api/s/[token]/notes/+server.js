import { json, error } from '@sveltejs/kit';
import { addGuestNote } from '$lib/server/callShare.js';
import { allow } from '$lib/server/auth.js';
import { clientIp } from '$lib/server/authFlow.js';

// a guest on a share link leaves a note: POST { name, fileId, at, text }. No account, so it's rate limited.
export async function POST(event) {
  const { params, request } = event;
  const ip = clientIp(event);
  if (!allow(`gnote:${ip}`, 20, 10 * 60e3) || !allow(`gnote-t:${params.token}`, 100, 60 * 60e3)) error(429, 'Too many notes for now. Try again in a few minutes.');
  const b = await request.json().catch(() => ({}));
  try {
    return json({ note: addGuestNote(params.token, b) });
  } catch (e) {
    error(400, e.message);
  }
}
