import { getSettings } from '$lib/server/db.js';
import { feedbackList } from '$lib/server/feedback.js';

// Reporting → Feedback: calls someone else has reviewed or left notes on (teammates and share-link guests)
export function load({ locals }) {
  return { items: feedbackList(locals.dataUserId), tz: getSettings().timezone };
}
