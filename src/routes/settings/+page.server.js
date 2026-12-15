import { db, ownOffers, ownRows, getSettings, isOwner, currentUser } from '$lib/server/db.js';
import { listForms, listRules, alertEmail, tallyReady } from '$lib/server/forms.js';
import { mailAccounts } from '$lib/server/mail.js';
import { subCount } from '$lib/server/push.js';
import { mailOn } from '$lib/server/sysmail.js';
export function load() {
  const n = (sql) => db.prepare(sql).get().n;
  const counts = {
    calls: n(`SELECT COUNT(*) n FROM calls WHERE status != 'cancelled' AND ${ownOffers()}`),
    recordings: n(`SELECT COUNT(*) n FROM fathom WHERE ${ownRows()}`),
    linked: n(`SELECT COUNT(*) n FROM calls WHERE fathom_id IS NOT NULL AND ${ownOffers()}`),
    sdrDays: n(`SELECT COUNT(*) n FROM sdr_days WHERE ${ownOffers()}`),
    closeDays: n(`SELECT COUNT(*) n FROM close_days WHERE ${ownOffers()}`)
  };
  // pre-call forms and how you hear about them
  const forms = {
    ready: tallyReady(),
    list: listForms().map((f) => ({ ...f, rules: listRules(f.id) })),
    alertEmail: alertEmail(),
    accounts: mailAccounts().map((a) => a.email),
    browsers: subCount()
  };
  // your own Fathom and Tally keys (only whether they're set; the keys never go to the browser)
  const s = getSettings();
  const keys = {
    fathom: !!s['fathom.apiKey'],
    tally: !!s['tally.apiKey'],
    // the first account can fall back on the server's own .env keys
    serverFathom: isOwner() && !!process.env.FATHOM_API_KEY,
    serverTally: isOwner() && !!process.env.TALLY_API_KEY,
    personalCalendar: isOwner(),
    // Google sign-in is set up on this server (needed to connect a calendar)
    googleClient: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI)
  };
  // emails about your calls: on unless you've switched them off (they need a confirmed address and mail set up)
  const notify = { reviewEmail: s['notify.reviewEmail'] !== '0', mailOn: mailOn(), verified: !!db.prepare('SELECT email_verified_at v FROM users WHERE id = ?').get(currentUser())?.v };
  return { counts, forms, keys, notify };
}
