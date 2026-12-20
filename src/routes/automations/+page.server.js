import { db, listOffers } from '$lib/server/db.js';
import { mailAccounts } from '$lib/server/mail.js';
import { listAutomations, TRIGGERS, channelsNow, PLACEHOLDERS } from '$lib/server/automations.js';
import { offerAccount } from '$lib/server/calendars.js';
import { igAccountFor, listRules, RULE_KINDS } from '$lib/server/instagram.js';

export function load({ locals }) {
  // leads on the open offer to preview an email against
  const leads = db
    .prepare("SELECT id, business, contact, email FROM leads WHERE offer_id = ? ORDER BY (email != '') DESC, updated_at DESC LIMIT 1000")
    .all(locals.offer.id)
    .map((l) => ({ id: l.id, name: l.contact && l.business ? `${l.contact}, ${l.business}` : l.contact || l.business || `Lead ${l.id}`, email: l.email }));
  return {
    // this offer's automations (and any for all offers), sending from this offer's account
    automations: listAutomations().filter((a) => a.offerId == null || a.offerId === locals.offer.id),
    accounts: mailAccounts().filter((a) => a.email === offerAccount(locals.offer.id)),
    offerId: locals.offer.id,
    offerName: locals.offer.name,
    allOffers: listOffers({ includeArchived: false }).map((o) => ({ id: o.id, name: o.name })),
    leads,
    triggers: TRIGGERS,
    channels: channelsNow(),
    placeholders: PLACEHOLDERS,
    // Instagram automations (once Instagram is connected)
    ig: igAccountFor(locals.offer.id) ? { username: igAccountFor(locals.offer.id).username, rules: listRules(locals.offer.id), kinds: RULE_KINDS } : null
  };
}
