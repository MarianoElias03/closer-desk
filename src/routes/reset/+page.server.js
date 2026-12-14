import { resetValid } from '$lib/server/auth.js';
export function load({ url }) {
  const token = url.searchParams.get('t') || '';
  return { token, valid: resetValid(token) };
}
