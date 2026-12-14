import { json } from '@sveltejs/kit';
import { getFlow, setFlow } from '$lib/server/reviews.js';

// your closer flow: the steps of each phase and your conversation toolbox
export const GET = () => json({ flow: getFlow() });

export async function PUT({ request }) {
  const b = await request.json().catch(() => ({}));
  return json({ flow: setFlow(b) });
}
