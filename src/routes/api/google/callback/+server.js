import { redirect } from '@sveltejs/kit';
import { finishConnect } from '$lib/server/mail.js';
import { logError } from '$lib/server/admin.js';

// Google sends you back here after "Connect Google" (GOOGLE_REDIRECT_URI points at this address).
// It runs as you (your session cookie comes with the redirect) and only accepts a sign-in you started.
export async function GET({ url, locals }) {
  const back = (q) => redirect(303, `/settings?${q}#email`);
  if (url.searchParams.get('error')) back(`google_error=${encodeURIComponent(url.searchParams.get('error') === 'access_denied' ? 'You cancelled on the Google screen' : url.searchParams.get('error'))}`);
  if (!url.searchParams.get('state') || !url.searchParams.get('code')) back('google_error=That+sign-in+link+was+incomplete.+Start+again.');
  let account;
  try {
    account = await finishConnect(url.href);
  } catch (e) {
    logError(e, { userId: locals.user?.id, path: '/api/google/callback' });
    back(`google_error=${encodeURIComponent(e.message)}`);
  }
  back(`google_connected=${encodeURIComponent(account.email)}${account.calendar ? '' : '&no_calendar=1'}`);
}
