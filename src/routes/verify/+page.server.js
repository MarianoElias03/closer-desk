import { redirect } from '@sveltejs/kit';
export function load({ locals, url }) {
  if (!locals.user) redirect(303, '/login');
  if (!locals.user.needsVerify && !locals.user.pendingEmail) redirect(303, '/dashboard');
  const next = url.searchParams.get('next') || '';
  return { email: locals.user.needsVerify ? locals.user.email : locals.user.pendingEmail, signup: locals.user.needsVerify, next: next.startsWith('/') && !next.startsWith('//') ? next : '' };
}
