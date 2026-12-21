import { json, error } from '@sveltejs/kit';
import { listTemplates, saveTemplate, deleteTemplate } from '$lib/server/emailTemplates.js';

// your email templates: GET the list, POST { id?, name, subject, body, offerId } to make or change one, DELETE ?id=
export function GET() {
  return json({ templates: listTemplates() });
}
export async function POST({ request }) {
  const b = await request.json().catch(() => ({}));
  try {
    return json({ template: saveTemplate(b) });
  } catch (e) {
    error(400, e.message);
  }
}
export function DELETE({ url }) {
  try {
    deleteTemplate(url.searchParams.get('id'));
    return json({ ok: true });
  } catch (e) {
    error(404, e.message);
  }
}
