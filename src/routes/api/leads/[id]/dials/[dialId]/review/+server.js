import { json, error } from '@sveltejs/kit';
import { saveDialReview, removeDialReview } from '$lib/server/reviews.js';

// your review of a closing call in a lead's history, against your closer flow (the guard has checked it's yours)
export async function PUT({ params, request }) {
  const b = await request.json().catch(() => ({}));
  try {
    return json({ review: saveDialReview(params.dialId, b) });
  } catch (e) {
    error(400, e.message);
  }
}
export const DELETE = ({ params }) => json({ removed: removeDialReview(params.dialId) });
