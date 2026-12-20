import { redirect } from '@sveltejs/kit';

// The homepage is for people who aren't signed in. Signed in, / goes straight to your dashboard.
export function load({ locals }) {
  if (locals.user) redirect(303, '/dashboard');
}
