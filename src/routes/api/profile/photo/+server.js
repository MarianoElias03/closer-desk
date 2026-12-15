import { json, error } from '@sveltejs/kit';
import { savePhoto, removePhoto } from '$lib/server/profile.js';

// your profile photo: POST the image as the body (the page shrinks it first), DELETE to go back to the icon
export async function POST({ request, locals }) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > 2 * 1024 * 1024) error(413, 'That photo is over 2 MB');
  try {
    return json({ profile: savePhoto(locals.user.id, Buffer.from(await request.arrayBuffer())) });
  } catch (e) {
    error(400, e.message);
  }
}
export const DELETE = ({ locals }) => json({ profile: removePhoto(locals.user.id) });
