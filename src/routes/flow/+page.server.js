import { getSettings } from '$lib/server/db.js';
import { getFlow, reviewsFor } from '$lib/server/reviews.js';

// Closer flow: how your calls score phase by phase, each reviewed call, the flow's steps and your toolbox
export function load({ locals }) {
  return { flow: getFlow(), reviews: reviewsFor(locals.offer.id), tz: getSettings().timezone };
}
