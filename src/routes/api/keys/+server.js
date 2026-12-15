import { json, error } from '@sveltejs/kit';
import { listKeys, createKey, deleteKey } from '$lib/server/apiKeys.js';

// your personal access keys: GET the list, POST { name, scope } to make one (the key comes back once),
// DELETE ?id= to delete one. Always the signed-in account's own (never "view as").
export const GET = ({ locals }) => json({ keys: listKeys(locals.user.id) });
export async function POST({ request, locals }) {
  if (locals.user.viewAs) error(403, 'Make keys from your own account, not while viewing someone else');
  const b = await request.json().catch(() => ({}));
  try {
    return json({ key: createKey(locals.user.id, b) });
  } catch (e) {
    error(400, e.message);
  }
}
export function DELETE({ url, locals }) {
  return json({ removed: deleteKey(locals.user.id, url.searchParams.get('id')) });
}
