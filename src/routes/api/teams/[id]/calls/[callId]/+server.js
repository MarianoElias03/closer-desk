import { json, error } from '@sveltejs/kit';
import { addTeamNote, removeTeamNote } from '$lib/server/callShare.js';

// feedback on a call up for review (the guard has checked you're a member and the call is up)
// POST { action: 'note', fileId, at, text } | { action: 'remove-note', noteId }
export async function POST({ params, request, locals }) {
  const b = await request.json().catch(() => ({}));
  try {
    if (b.action === 'note') return json({ note: addTeamNote(params.id, params.callId, locals.dataUserId, b) });
    if (b.action === 'remove-note') return json({ removed: removeTeamNote(params.id, params.callId, locals.dataUserId, b.noteId) });
  } catch (e) {
    error(400, e.message);
  }
  error(400, 'Unknown action');
}
