import { json, error } from '@sveltejs/kit';
import { receiveHook } from '$lib/server/phone/index.js';
import { logError } from '$lib/server/admin.js';

// Calls and texts from Aircall, JustCall, Dialpad and Zoom Phone. Open (they have no session): ?k= is the install's
// secret token, and each provider's own check (token, signature) runs too.
export async function POST({ request, url }) {
  const raw = await request.text();
  try {
    const reply = receiveHook(url.searchParams.get('k'), raw, request.headers, process.env.ORIGIN || url.origin);
    if (reply) return json(reply);
  } catch (e) {
    if (e.status === 401 || e.status === 404) {
      logError(e, { path: '/api/hooks/phone' });
      error(e.status, e.message);
    }
    // anything else: still 200, or the provider retries the same delivery for hours
    logError(e, { path: '/api/hooks/phone' });
  }
  return json({ ok: true });
}
