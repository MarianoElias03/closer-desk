import { error } from '@sveltejs/kit';
import { userProfile } from '$lib/server/userProfile.js';
import { getSettings } from '$lib/server/db.js';

// someone's profile (what you may see of it is decided in userProfile)
export function load({ params, locals }) {
  const p = userProfile(params.username, { id: locals.user.id, isAdmin: !!locals.user.isAdmin && !locals.user.viewAs });
  if (!p) error(404, 'No one has that username');
  return { p, tz: getSettings().timezone };
}
