import { error } from '@sveltejs/kit';
import { sharedCall } from '$lib/server/callShare.js';

// a call someone shared with a link: read-only, no account needed
export function load({ params, setHeaders }) {
  const got = sharedCall(params.token);
  if (!got) error(404, 'This link has stopped working. Ask whoever sent it for a new one.');
  setHeaders({ 'cache-control': 'private, no-store' });
  return got;
}
