import { json, error } from '@sveltejs/kit';
import { listRules, saveRule, deleteRule } from '$lib/server/instagram.js';

export const GET = () => json({ rules: listRules() });
// save one: { rule }
export async function POST({ request }) {
  const { rule } = await request.json().catch(() => ({}));
  try {
    return json({ rule: await saveRule(rule || {}) });
  } catch (e) {
    error(400, e.message);
  }
}
// delete: ?id=
export function DELETE({ url }) {
  return json({ removed: deleteRule(url.searchParams.get('id')) });
}
