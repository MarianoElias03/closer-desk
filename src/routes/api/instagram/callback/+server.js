import { redirect } from '@sveltejs/kit';
import { finishConnect } from '$lib/server/instagram.js';
import { logError } from '$lib/server/admin.js';

// Instagram sends people back here after "Connect Instagram"
export async function GET({ url, cookies, locals }) {
  if (!locals.user) redirect(303, '/login');
  const back = (q) => redirect(303, `/inbox?${q}`);
  const state = url.searchParams.get('state') || '';
  const want = cookies.get('ig_state');
  const offerId = Number(cookies.get('ig_offer')) || null;
  cookies.delete('ig_state', { path: '/api/instagram' });
  cookies.delete('ig_offer', { path: '/api/instagram' });
  if (url.searchParams.get('error')) back(`ig_error=${encodeURIComponent(url.searchParams.get('error_reason') === 'user_denied' ? 'You cancelled on the Instagram screen' : url.searchParams.get('error_description') || 'Instagram said no')}`);
  if (!state || state !== want) back('ig_error=That+sign-in+link+expired.+Start+again.');
  let out;
  try {
    out = await finishConnect(url.searchParams.get('code') || '', `${url.origin}/api/instagram/callback`, offerId);
  } catch (e) {
    logError(e, { userId: locals.user?.id, path: '/api/instagram/callback' });
    back(`ig_error=${encodeURIComponent(e.message)}`);
  }
  back(`ig=connected&as=${encodeURIComponent(out.username)}`);
}
