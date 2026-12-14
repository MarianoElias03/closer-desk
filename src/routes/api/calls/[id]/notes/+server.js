import { json, error } from '@sveltejs/kit';
import { addOwnNote, removeOwnerNote } from '$lib/server/callShare.js';

// your notes on your own call's recordings: POST { fileId, at, text }; DELETE ?note=<id> (any note on your call)
export async function POST({ params, request, locals }) {
  const b = await request.json().catch(() => ({}));
  try {
    return json({ note: addOwnNote(params.id, locals.dataUserId, b) });
  } catch (e) {
    error(400, e.message);
  }
}
export function DELETE({ params, url }) {
  return json({ removed: removeOwnerNote(params.id, url.searchParams.get('note')) });
}
