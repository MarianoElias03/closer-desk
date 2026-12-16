import { json, error } from '@sveltejs/kit';
import { deleteAccount } from '$lib/server/accountDelete.js';
import { COOKIE } from '$lib/server/auth.js';

// delete your own account for good: { confirm: your username }. Never "view as".
export async function POST({ request, locals, cookies }) {
  if (!locals.user) error(401, 'Sign in first');
  if (locals.user.viewAs) error(400, 'Stop "view as" first');
  const b = await request.json().catch(() => ({}));
  try {
    const r = deleteAccount(locals.user.id, b.confirm);
    cookies.delete(COOKIE, { path: '/' });
    return json({ deleted: true, ...r });
  } catch (e) {
    error(400, e.message);
  }
}
