import { igStatus, threads, thread } from '$lib/server/instagram.js';
import { phoneInfo, smsThreads } from '$lib/server/phone/index.js';
import { listOffers } from '$lib/server/db.js';

export function load({ locals, url }) {
  const status = igStatus(locals.offer?.id);
  const phone = phoneInfo();
  const texts = !!phone?.sms;
  // Instagram unless asked for texts, or texts are all there is
  const tab = url.searchParams.get('tab') === 'sms' || (texts && !status.connected && !status.configured) ? 'sms' : 'instagram';
  const want = url.searchParams.get('with');
  const list = status.connected ? threads(locals.offer?.id) : [];
  const open = tab === 'instagram' && status.connected && want ? thread(want, locals.offer?.id) : null;
  return { status, threads: list, open, tab, phone, texts, sms: texts ? smsThreads() : [], isAdmin: !!locals.user?.isAdmin, offers: listOffers({ includeArchived: false }).map((o) => ({ id: o.id, name: o.name })), offerId: locals.offer?.id ?? null, offerName: locals.offer?.name || '' };
}
