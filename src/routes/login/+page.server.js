import { redirect } from '@sveltejs/kit';
import { hasUsers, inviteValid, signupMode } from '$lib/server/auth.js';
import { turnstileSiteKey } from '$lib/server/authFlow.js';
import { teamForInvite } from '$lib/server/teams.js';
import { googleLoginOn } from '$lib/server/googleLogin.js';
export function load({ locals, url }) {
  const next = url.searchParams.get('next') || '/dashboard';
  if (locals.user) redirect(303, next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard');
  const invite = url.searchParams.get('invite');
  // came from a team's invite link (/teams/join?t=...): they can make an account even if sign-up is closed
  let team = null;
  try {
    const t = new URL(next, url.origin);
    if (t.pathname === '/teams/join') team = teamForInvite(t.searchParams.get('t'));
  } catch {}
  return {
    setup: !hasUsers(),
    next,
    invite: invite ? { token: invite, valid: inviteValid(invite) } : null,
    signup: signupMode() === 'open' || !!team,
    team: team ? { name: team.name, token: new URL(next, url.origin).searchParams.get('t') } : null,
    // ?mode=signup or ?start=signup (the homepage's Start for free) opens on Create account
    start: [url.searchParams.get('mode'), url.searchParams.get('start')].includes('signup') || team || next.startsWith('/offers/join') ? 'signup' : 'signin',
    turnstile: turnstileSiteKey(),
    google: googleLoginOn(),
    googleError: url.searchParams.get('google_error') || ''
  };
}
