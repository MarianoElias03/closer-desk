import { json, error } from '@sveltejs/kit';
import { saveReview, removeReview } from '$lib/server/reviews.js';

// PUT { scores: { open, pain, ... toolbox }, notes: { open: '...' }, summary, wins: [], fixes: [], reviewer }
export async function PUT({ params, request }) {
  const b = await request.json().catch(() => ({}));
  try {
    return json({ review: saveReview(params.id, b) });
  } catch (e) {
    error(/not found/i.test(e.message) ? 404 : 400, e.message);
  }
}

export function DELETE({ params }) {
  return json({ removed: removeReview(params.id) });
}
