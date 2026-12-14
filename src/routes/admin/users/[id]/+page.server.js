import { error } from '@sveltejs/kit';
import { userDetail } from '$lib/server/admin.js';
export function load({ locals, params }) {
  if (!locals.user?.isAdmin) error(404, 'Not found');
  const u = userDetail(params.id);
  if (!u) error(404, 'No such account');
  return { u, me: locals.user.id };
}
