import { json, error } from '@sveltejs/kit';
import { getForm, setFormOffer, saveRules, removeForm, listRules } from '$lib/server/forms.js';

// PATCH { offerId } and/or { rules: [{ questionId, question, answer, tag }] }
export async function PATCH({ params, request }) {
  if (!getForm(params.id)) error(404, 'Form not found');
  const b = await request.json().catch(() => ({}));
  try {
    if ('offerId' in b) setFormOffer(params.id, b.offerId == null ? null : Number(b.offerId));
    if ('rules' in b) saveRules(params.id, b.rules);
  } catch (e) {
    error(400, String(e.message || e));
  }
  return json({ form: getForm(params.id), rules: listRules(params.id) });
}
export function DELETE({ params }) {
  removeForm(params.id);
  return json({ ok: true });
}
