import { json, error } from '@sveltejs/kit';
import { addLeadNote } from '$lib/server/db.js';

// a note on the lead's timeline: POST { text } (the guard has checked the lead is yours)
export async function POST({ params, request }) {
  const b = await request.json().catch(() => ({}));
  try {
    addLeadNote(params.id, b.text);
  } catch (e) {
    error(400, e.message);
  }
  return json({ ok: true });
}
