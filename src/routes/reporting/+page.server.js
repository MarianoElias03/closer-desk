import { redirect } from '@sveltejs/kit';

// /reporting itself: the first report this offer has (Dialling for dialling offers, else Closing)
export function load({ locals }) {
  const roles = locals.offer?.roles || [];
  redirect(303, roles.includes('sdr') ? '/reporting/dialling' : roles.includes('closing') ? '/reporting/closing' : locals.user?.isAdmin ? '/admin' : '/dashboard');
}
