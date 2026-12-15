import { json, error } from '@sveltejs/kit';
import { profileOf, saveProfile } from '$lib/server/profile.js';

// your profile: GET it, PATCH { name, bio, icon, color }. Always your own (never "view as").
export const GET = ({ locals }) => json({ profile: profileOf(locals.user.id) });
export async function PATCH({ request, locals }) {
  const b = await request.json().catch(() => ({}));
  try {
    return json({ profile: saveProfile(locals.user.id, b) });
  } catch (e) {
    error(400, e.message);
  }
}
