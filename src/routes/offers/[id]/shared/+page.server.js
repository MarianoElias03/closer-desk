import { sharingOf } from '$lib/server/sharedOffers.js';
import { report } from '$lib/server/report.js';
import { getSettings } from '$lib/server/db.js';

// a shared offer's page: its owner (and people they let) see everyone's numbers on it together;
// the owner also manages the link and who uses it. The guard has checked you may see it.
export function load({ params, url, locals }) {
  return {
    s: sharingOf(params.id, locals.dataUserId),
    r: report({ kind: 'offer', offerId: Number(params.id) }, url.searchParams.get('p') || 'month', getSettings().timezone)
  };
}
