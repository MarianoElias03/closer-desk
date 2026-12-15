import { redirect, error } from '@sveltejs/kit';
import { googleLoginOn, loginUrl } from '$lib/server/googleLogin.js';

// "Continue with Google": off to Google's account picker (?next, and ?team or ?invite from an invite link)
export function GET({ url, request }) {
  if (!googleLoginOn()) error(404, 'Google sign-in is not set up');
  const q = url.searchParams;
  redirect(303, loginUrl({ next: q.get('next') || '/dashboard', team: q.get('team') || '', invite: q.get('invite') || '', device: q.get('device') || request.headers.get('user-agent') || '' }));
}
