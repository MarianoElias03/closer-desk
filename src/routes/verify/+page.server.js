import { redirect } from '@sveltejs/kit';
export function load({ locals }) {
  if (!locals.user) redirect(303, '/login');
  if (!locals.user.needsVerify && !locals.user.pendingEmail) redirect(303, '/');
  return { email: locals.user.needsVerify ? locals.user.email : locals.user.pendingEmail, signup: locals.user.needsVerify };
}
