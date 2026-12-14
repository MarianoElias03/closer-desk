import { db } from '$lib/server/db.js';
import { listForms, listRules, alertEmail, tallyReady } from '$lib/server/forms.js';
import { mailAccounts } from '$lib/server/mail.js';
import { subCount } from '$lib/server/push.js';
export function load() {
  const counts = {
    calls: db.prepare("SELECT COUNT(*) n FROM calls WHERE status != 'cancelled'").get().n,
    recordings: db.prepare('SELECT COUNT(*) n FROM fathom').get().n,
    linked: db.prepare('SELECT COUNT(*) n FROM calls WHERE fathom_id IS NOT NULL').get().n,
    sdrDays: db.prepare('SELECT COUNT(*) n FROM sdr_days').get().n,
    closeDays: db.prepare('SELECT COUNT(*) n FROM close_days').get().n
  };
  // pre-call forms and how you hear about them
  const forms = {
    ready: tallyReady(),
    list: listForms().map((f) => ({ ...f, rules: listRules(f.id) })),
    alertEmail: alertEmail(),
    accounts: mailAccounts().map((a) => a.email),
    browsers: subCount()
  };
  return { counts, forms };
}
