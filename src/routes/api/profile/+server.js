import { json, error } from '@sveltejs/kit';
import { profileOf, saveProfile } from '$lib/server/profile.js';
import { setIdentity } from '$lib/server/identity.js';

// your profile: GET it, PATCH { first, last, username, bio, icon, color }. Always your own (never "view as").
export const GET = ({ locals }) => json({ profile: profileOf(locals.user.id) });
export async function PATCH({ request, locals }) {
  const b = await request.json().catch(() => ({}));
  try {
    if ('first' in b || 'last' in b || 'username' in b) setIdentity(locals.user.id, b);
    const { name, first, last, username, ...rest } = b;
    return json({ profile: saveProfile(locals.user.id, rest) });
  } catch (e) {
    error(400, e.message);
  }
}
