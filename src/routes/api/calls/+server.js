import { json, error } from '@sveltejs/kit';
import { createManualCall } from '$lib/server/db.js';
// a call added by hand; its type is one of this offer's calendar keywords
export async function POST({ request, locals }) {
  const b = await request.json();
  if (!b.prospect || !b.start) error(400, 'Add a name and a start time');
  const kinds = String(locals.offer.keywords || '').split(',').map((k) => k.trim()).filter(Boolean);
  const kind = kinds.find((k) => k.toLowerCase() === String(b.kind || '').trim().toLowerCase()) || kinds[0] || 'Sales call';
  return json({ call: createManualCall(locals.offer.id, { ...b, kind }) });
}
