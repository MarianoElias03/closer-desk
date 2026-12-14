import { lastSync, connections } from '$lib/server/sync.js';
import { getSettings, listOffers, closeReasonsUsed } from '$lib/server/db.js';
import { dayKey } from '$lib/time.js';
import { formForOffer, newAnswerCount } from '$lib/server/forms.js';
export function load({ locals }) {
  const s = getSettings();
  return { ownerName: process.env.OWNER_NAME || '', tz: s.timezone, today: dayKey(Date.now(), s.timezone), lastSync: lastSync(), connections: connections(), offer: locals.offer, offers: listOffers(), user: locals.user ? { username: locals.user.username } : null, closeReasons: locals.offer ? closeReasonsUsed(locals.offer.id) : {},
    // the pre-call form for this offer (for "Copy form link") and how many answers wait for review
    preForm: (() => {
      const f = locals.offer && formForOffer(locals.offer.id);
      return f ? { id: f.id, url: f.url } : null;
    })(),
    formsNew: locals.offer ? newAnswerCount(locals.offer.id) : 0
  };
}
