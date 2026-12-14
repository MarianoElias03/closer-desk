import { redirect } from '@sveltejs/kit';
import { hasUsers, inviteValid, signupMode } from '$lib/server/auth.js';
import { turnstileSiteKey } from '$lib/server/authFlow.js';
export function load({ locals, url }) {
  const next = url.searchParams.get('next') || '/';
  if (locals.user) redirect(303, next.startsWith('/') && !next.startsWith('//') ? next : '/');
  const invite = url.searchParams.get('invite');
  return {
    setup: !hasUsers(),
    next,
    invite: invite ? { token: invite, valid: inviteValid(invite) } : null,
    signup: signupMode() === 'open',
    start: url.searchParams.get('mode') === 'signup' ? 'signup' : 'signin',
    turnstile: turnstileSiteKey()
  };
}
