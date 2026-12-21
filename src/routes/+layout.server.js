import { lastSync, connections } from '$lib/server/sync.js';
import { getSettings, listOffers, closeReasonsUsed, isOwner } from '$lib/server/db.js';
import { dayKey } from '$lib/time.js';
import { formForOffer, newAnswerCount } from '$lib/server/forms.js';
import { profileOf } from '$lib/server/profile.js';
import { unreadTeams } from '$lib/server/teamFeed.js';
import { newFeedbackCount } from '$lib/server/feedback.js';
import { parseHours, parseBlocks } from '$lib/hours.js';
import { igAccountFor, unreadCount, igConfigured } from '$lib/server/instagram.js';
import { phoneInfo, smsUnread } from '$lib/server/phone/index.js';
import { stripeInstall } from '$lib/server/stripe.js';
export function load({ locals }) {
  // signed out (the sign-in and invite pages): nothing about anyone's data
  if (!locals.user) return { user: null, offer: null, offers: [], connections: {}, lastSync: null, closeReasons: {}, preForm: null, formsNew: 0, feedbackNew: 0, ownerName: '' };
  const s = getSettings();
  return { ownerName: (isOwner() ? process.env.OWNER_NAME : '') || locals.user?.viewAs?.username || locals.user?.name || '', tz: s.timezone, today: dayKey(Date.now(), s.timezone), lastSync: lastSync(), connections: connections(), offer: locals.offer, offers: listOffers(), user: locals.user ? { username: locals.user.username, name: locals.user.name, email: locals.user.email, pendingEmail: locals.user.pendingEmail, isAdmin: locals.user.isAdmin, viewAs: locals.user.viewAs, profile: profileOf(locals.user.id) } : null, ...(() => {
      const u = unreadTeams(locals.dataUserId ?? locals.user.id);
      return { teamsNew: u.total, teamsNewBy: u.byTeam, feedbackNew: newFeedbackCount(locals.dataUserId ?? locals.user.id) };
    })(), closeReasons: locals.offer ? closeReasonsUsed(locals.offer.id) : {},
    // the pre-call form for this offer (for "Copy form link") and how many answers wait for review
    preForm: (() => {
      const f = locals.offer && formForOffer(locals.offer.id);
      return f ? { id: f.id, url: f.url } : null;
    })(),
    formsNew: locals.offer ? newAnswerCount(locals.offer.id) : 0,
    // Instagram inbox: connected, and how many conversations wait for you
    // Instagram for the open offer (its own account, or the one for other offers)
    ...(() => {
      const a = igAccountFor(locals.offer?.id);
      return { ig: { configured: igConfigured(), connected: !!a, unread: a ? unreadCount(locals.offer?.id) : 0 }, adsOn: a?.mode === 'fb' };
    })(),
    stripeOn: !!stripeInstall(),
    // the phone system (Aircall, JustCall, Dialpad, Zoom Phone), and unread texts
    ...(() => {
      const phone = phoneInfo();
      return { phone, smsUnread: phone?.sms ? smsUnread() : 0 };
    })(),
    // your business hours (Calendar's business-hours view)
    hours: parseHours(s['calendar.hours']),
    // your day plan (Settings > Business hours), shown on Today and the Calendar only
    blocks: parseBlocks(s['calendar.blocks']),
    // your sidebar's order and what you've hidden (Tasks starts hidden)
    navLayout: (() => {
      try {
        const v = JSON.parse(s['nav.layout'] || '');
        return { order: Array.isArray(v.order) ? v.order : [], hidden: Array.isArray(v.hidden) ? v.hidden : ['/tasks'] };
      } catch {
        return { order: [], hidden: ['/tasks'] };
      }
    })()
  };
}
