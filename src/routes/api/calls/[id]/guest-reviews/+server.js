import { json } from '@sveltejs/kit';
import { removeGuestReview } from '$lib/server/callShare.js';

// remove a review a guest left on your shared call: DELETE ?review=<id> (the guard has checked the call is yours)
export function DELETE({ params, url }) {
  return json({ removed: removeGuestReview(params.id, url.searchParams.get('review')) });
}
