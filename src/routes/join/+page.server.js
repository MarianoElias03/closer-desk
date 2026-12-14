import { redirect } from '@sveltejs/kit';
// Invite links are /join?t=<token>: the sign-in page takes it from there.
export function load({ url }) {
  redirect(303, `/login?invite=${encodeURIComponent(url.searchParams.get('t') || '')}`);
}
