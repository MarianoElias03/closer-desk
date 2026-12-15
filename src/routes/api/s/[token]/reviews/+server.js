import { json, error } from '@sveltejs/kit';
import { addGuestReview } from '$lib/server/callShare.js';
import { allow } from '$lib/server/auth.js';
import { clientIp } from '$lib/server/authFlow.js';

// a guest on a share link reviews the call: POST { name, scores, notes, summary }. No account, so it's rate limited.
export async function POST(event) {
  const { params, request } = event;
  if (!allow(`greview:${clientIp(event)}`, 5, 60 * 60e3) || !allow(`greview-t:${params.token}`, 30, 60 * 60e3)) error(429, 'Too many reviews for now. Try again later.');
  const b = await request.json().catch(() => ({}));
  try {
    return json({ review: addGuestReview(params.token, b) });
  } catch (e) {
    error(400, e.message);
  }
}
