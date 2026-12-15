import { json, error } from '@sveltejs/kit';
import { getColdLead, getOffer } from '$lib/server/db.js';
import { getValues, saveValues, precallDraft, precallVideo } from '$lib/server/precall.js';
import { mailAccounts, mailReady } from '$lib/server/mail.js';
import { regularGuests } from '$lib/server/booking.js';
import { offerAccount } from '$lib/server/calendars.js';

// the offer's pre-call setup and what's filled in on this lead, plus what the send box needs
// (draft, accounts to send from, regular guests)
export function GET({ params, locals }) {
  if (!getColdLead(locals.offer.id, params.id)) error(404, 'Lead not found');
  // this offer's own account only
  const accounts = mailAccounts().filter((a) => a.email === offerAccount(locals.offer.id));
  return json({
    config: getOffer(locals.offer.id).precall,
    values: getValues(params.id),
    draft: precallDraft(locals.offer.id, params.id, accounts[0]?.name || ''),
    accounts,
    mailReady: mailReady(),
    guests: regularGuests(),
    video: precallVideo()
  });
}
// POST { values: { [item id]: value } }
export async function POST({ params, request, locals }) {
  if (!getColdLead(locals.offer.id, params.id)) error(404, 'Lead not found');
  const b = await request.json().catch(() => ({}));
  return json({ values: saveValues(params.id, getOffer(locals.offer.id).precall, b.values || {}) });
}
