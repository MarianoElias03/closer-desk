import { redirect } from '@sveltejs/kit';
import { finishConnect } from '$lib/server/mail.js';
import { isLoginState, finishLogin } from '$lib/server/googleLogin.js';
import { COOKIE, cookieOpts } from '$lib/server/auth.js';
import { clientIp } from '$lib/server/authFlow.js';
import { logError } from '$lib/server/admin.js';

// Google sends people back here, for two things (told apart by the one-time state):
// - "Continue with Google" on the sign-in page: sign in, or make the account
// - "Connect" in Settings > Email accounts: runs as you and only accepts a sign-in you started
export async function GET(event) {
  const { url, locals, cookies, request } = event;
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  const gErr = url.searchParams.get('error');

  if (isLoginState(state)) {
    const fail = (msg) => redirect(303, `/login?google_error=${encodeURIComponent(msg)}`);
    if (gErr) fail(gErr === 'access_denied' ? 'You cancelled on the Google screen' : `Google said: ${gErr}`);
    let out;
    try {
      out = await finishLogin(state, code, clientIp(event));
    } catch (e) {
      logError(e, { path: '/api/google/callback (sign-in)' });
      fail(e.message);
    }
    cookies.set(COOKIE, out.token, cookieOpts(url, request));
    redirect(303, out.next);
  }

  if (!locals.user) redirect(303, '/login');
  const back = (q) => redirect(303, `/settings?${q}#email`);
  if (gErr) back(`google_error=${encodeURIComponent(gErr === 'access_denied' ? 'You cancelled on the Google screen' : gErr)}`);
  if (!state || !code) back('google_error=That+sign-in+link+was+incomplete.+Start+again.');
  let account;
  try {
    account = await finishConnect(url.href);
  } catch (e) {
    logError(e, { userId: locals.user?.id, path: '/api/google/callback' });
    back(`google_error=${encodeURIComponent(e.message)}`);
  }
  back(`google_connected=${encodeURIComponent(account.email)}${account.calendar ? '' : '&no_calendar=1'}`);
}
