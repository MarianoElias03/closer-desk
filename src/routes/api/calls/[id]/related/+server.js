import { json, error } from '@sveltejs/kit';
import { getCall, relatedCalls } from '$lib/server/db.js';

// every call with the same person, so a list can offer a pick when there's more than one
export function GET({ params }) {
  const call = getCall(params.id);
  if (!call) error(404, 'Call not found');
  return json({ calls: relatedCalls(call) });
}
