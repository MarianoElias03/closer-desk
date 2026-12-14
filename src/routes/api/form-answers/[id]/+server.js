import { json, error } from '@sveltejs/kit';
import { updateAnswer } from '$lib/server/forms.js';

// PATCH { status: 'new' | 'reviewed' } and/or { callId } (null: not this person's call)
export async function PATCH({ params, request }) {
  const b = await request.json().catch(() => ({}));
  try {
    return json({ answer: updateAnswer(params.id, b) });
  } catch (e) {
    error(/not found/i.test(e.message) ? 404 : 400, e.message);
  }
}
