import { error, text, json } from '@sveltejs/kit';
import { signatureOk, receive } from '$lib/server/instagram.js';
import { logError } from '$lib/server/admin.js';

// Meta's webhook for Instagram messages. Open (Meta has no session); every delivery must carry a valid
// signature made with the app secret, so nobody else can post messages in.

// the one-off check when the callback URL is saved in the App Dashboard
export function GET({ url }) {
  const token = process.env.IG_WEBHOOK_TOKEN;
  if (url.searchParams.get('hub.mode') === 'subscribe' && token && url.searchParams.get('hub.verify_token') === token)
    return text(url.searchParams.get('hub.challenge') || '');
  error(403, 'Bad verify token');
}

export async function POST({ request }) {
  const raw = Buffer.from(await request.arrayBuffer());
  if (!signatureOk(raw, request.headers.get('x-hub-signature-256'))) {
    logError(new Error('Instagram webhook: signature did not match. Check IG_APP_SECRET, or set META_APP_SECRET to the App Secret from App settings > Basic.'), { path: '/api/instagram/webhook' });
    error(401, 'Bad signature');
  }
  let payload;
  try {
    payload = JSON.parse(raw.toString('utf8'));
  } catch {
    error(400, 'Bad JSON');
  }
  try {
    receive(payload);
  } catch (e) {
    // still 200: Meta would otherwise retry the same delivery for a day and a half
    logError(e, { path: '/api/instagram/webhook' });
  }
  return json({ ok: true });
}
