import { json, error } from '@sveltejs/kit';
import { listRules, saveRule, deleteRule } from '$lib/server/instagram.js';

export const GET = ({ locals }) => json({ rules: listRules(locals.offer?.id) });
// save one: { rule }
export async function POST({ request, locals }) {
  const { rule } = await request.json().catch(() => ({}));
  try {
    return json({ rule: await saveRule(rule || {}, locals.offer?.id) });
  } catch (e) {
    error(400, e.message);
  }
}
// delete: ?id=
export function DELETE({ url }) {
  return json({ removed: deleteRule(url.searchParams.get('id')) });
}
