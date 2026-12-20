import { json, error } from '@sveltejs/kit';
import { receiveStripe } from '$lib/server/stripe.js';
import { logError } from '$lib/server/admin.js';

// Stripe's webhook for one account (?k= is its secret token; each delivery is signed with the endpoint secret)
export async function POST({ request, url }) {
  const raw = await request.text();
  try {
    receiveStripe(url.searchParams.get('k'), raw, request.headers.get('stripe-signature'));
  } catch (e) {
    logError(e, { path: '/api/hooks/stripe' });
    // a bad signature or unknown hook: refuse; anything else: 200, or Stripe retries for days
    if (e.status === 401 || e.status === 404) error(e.status, e.message);
  }
  return json({ received: true });
}
