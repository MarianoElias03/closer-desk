import { error } from '@sveltejs/kit';
import { overview, recentErrors, adminHistory, listInvites } from '$lib/server/admin.js';
export function load({ locals }) {
  if (!locals.user?.isAdmin) error(404, 'Not found');
  return { ...overview(), errors: recentErrors(50), history: adminHistory(50), invites: listInvites(), me: locals.user.id };
}
