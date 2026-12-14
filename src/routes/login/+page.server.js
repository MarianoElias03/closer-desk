import { redirect } from '@sveltejs/kit';
import { hasUsers, inviteValid } from '$lib/server/auth.js';
export function load({ locals, url }) {
  const next = url.searchParams.get('next') || '/';
  if (locals.user) redirect(303, next.startsWith('/') && !next.startsWith('//') ? next : '/');
  const invite = url.searchParams.get('invite');
  return { setup: !hasUsers(), next, invite: invite ? { token: invite, valid: inviteValid(invite) } : null };
}
