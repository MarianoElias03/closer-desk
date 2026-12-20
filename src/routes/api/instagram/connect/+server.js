import { redirect, error } from '@sveltejs/kit';
import crypto from 'node:crypto';
import { authorizeUrl, igConfigured } from '$lib/server/instagram.js';

// "Connect Instagram": off to Instagram's sign-in, with a one-time state kept in a cookie
export function GET({ url, cookies, locals }) {
  if (!igConfigured()) error(503, 'Instagram isn’t set up on this server yet');
  const state = crypto.randomBytes(18).toString('base64url');
  cookies.set('ig_state', state, { path: '/api/instagram', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:', maxAge: 900 });
  // a new account goes on the offer you were on
  cookies.set('ig_offer', String(locals.offer?.id ?? ''), { path: '/api/instagram', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:', maxAge: 900 });
  redirect(303, authorizeUrl(`${url.origin}/api/instagram/callback`, state));
}
