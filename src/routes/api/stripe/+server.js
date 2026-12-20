import { json, error } from '@sveltejs/kit';
import { leadPayments, requestPayment, remind, cancelPayment, saveReminders, stripeInstall } from '$lib/server/stripe.js';

// a lead's payments: ?lead=<id>
export function GET({ url }) {
  return json({ on: !!stripeInstall(), payments: leadPayments(url.searchParams.get('lead')) });
}

// { action: 'request', lead, kind, amount, description, dueDays, send } | { action: 'remind', id, channel } |
// { action: 'cancel', id } | { action: 'reminders', reminders }
export async function POST({ request }) {
  const b = await request.json().catch(() => ({}));
  try {
    if (b.action === 'request') return json(await requestPayment(b.lead, b));
    if (b.action === 'remind') return json({ payment: await remind(b.id, b.channel || null) });
    if (b.action === 'cancel') return json({ ok: await cancelPayment(b.id) });
    if (b.action === 'reminders') return json({ reminders: saveReminders(b.reminders || {}) });
  } catch (e) {
    error(400, e.message);
  }
  error(400, 'Unknown action');
}
