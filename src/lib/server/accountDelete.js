import fs from 'node:fs';
import path from 'node:path';
import { db, asUser, getOffer } from './db.js';
import { wipeOffer } from './offerDelete.js';
import { leaveTeam } from './teams.js';
import { deleteTemplatesOf } from './emailTemplates.js';

/**
 * Deleting your account (Settings > Account, or the page Google Play links to). Everything that's yours
 * goes: every offer with its leads, calls, recordings and notes (each keeps only its anonymous totals,
 * the same as deleting an offer), your teams (ownership passes to the next person, or a team you're
 * alone in goes), your posts, comments and likes, notes you left on other people's calls, connected
 * accounts, keys, phones and browsers, settings, profile photo, and the account itself.
 * The admin log keeps its record of admin actions.
 */
const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const run = (sql, ...a) => {
  const t = sql.match(/(?:FROM|UPDATE) (\w+)/)?.[1];
  if (t && !has(t)) return;
  db.prepare(sql).run(...a);
};

export function deleteAccount(userId, confirm) {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(userId));
  if (!u) throw new Error('Account not found');
  if (String(confirm || '').trim().toLowerCase().replace(/^@/, '') !== String(u.username).toLowerCase()) throw new Error('Type your username to confirm');
  // the site always needs someone who can run it
  if (u.is_admin && !db.prepare('SELECT 1 FROM users WHERE is_admin = 1 AND disabled = 0 AND id != ?').get(u.id))
    throw new Error("You're the only admin. Make another account an admin first (Admin > the person > Make admin), then delete yours.");

  // teams first: ownership moves on (or a team you're alone in goes), your calls up for review come off
  for (const t of db.prepare('SELECT team_id FROM team_members WHERE user_id = ?').all(u.id)) leaveTeam(u.id, t.team_id);

  // every offer, with what's in it (recordings on disk too); anonymous totals are kept
  let offers = 0;
  for (const o of db.prepare('SELECT id FROM offers WHERE user_id = ?').all(u.id)) {
    asUser(u.id, () => {
      const full = getOffer(o.id);
      if (full) (wipeOffer(full), offers++);
    });
  }

  // email templates and the files on them
  if (has('email_templates')) deleteTemplatesOf(u.id);

  db.transaction(() => {
    // what you wrote in teams and on other people's calls
    run('DELETE FROM team_post_likes WHERE user_id = ?', u.id);
    run('DELETE FROM team_post_comments WHERE user_id = ?', u.id);
    const posts = has('team_posts') ? db.prepare('SELECT id FROM team_posts WHERE user_id = ?').all(u.id).map((r) => r.id) : [];
    for (const p of posts) {
      run('DELETE FROM team_post_likes WHERE post_id = ?', p);
      run('DELETE FROM team_post_comments WHERE post_id = ?', p);
    }
    run('DELETE FROM team_posts WHERE user_id = ?', u.id);
    run('DELETE FROM team_meetings WHERE user_id = ?', u.id);
    run('DELETE FROM call_notes WHERE user_id = ?', u.id);
    run('DELETE FROM call_shares WHERE user_id = ?', u.id);
    run('DELETE FROM offer_viewers WHERE user_id = ?', u.id);
    // pre-call forms and their answers
    const forms = has('forms') ? db.prepare('SELECT id FROM forms WHERE user_id = ?').all(u.id).map((r) => r.id) : [];
    for (const f of forms) {
      run('DELETE FROM form_answers WHERE form_id = ?', f);
      run('DELETE FROM form_rules WHERE form_id = ?', f);
    }
    run('DELETE FROM forms WHERE user_id = ?', u.id);
    // connections, recordings from Fathom, keys, phones and browsers, sign-in codes
    for (const t of ['fathom', 'mail_accounts', 'automations', 'api_keys', 'push_subs', 'push_devices', 'ig_accounts', 'ig_messages', 'ig_peers', 'integrations', 'phone_sms', 'phone_sms_reads', 'phone_calls', 'stripe_payments', 'ig_rules', 'ig_rule_runs', 'lead_tasks', 'callback_done', 'email_codes', 'pw_resets', 'sessions'])
      run(`DELETE FROM ${t} WHERE user_id = ?`, u.id);
    run('UPDATE error_log SET user_id = NULL WHERE user_id = ?', u.id);
    run('UPDATE invites SET used_by = NULL WHERE used_by = ?', u.id);
    run('DELETE FROM settings WHERE key LIKE ?', `u:${u.id}:%`);
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
  })();

  // the profile photo
  if (u.avatar) fs.rmSync(path.join(process.env.DATA_DIR || path.resolve('data'), 'avatars', path.basename(u.avatar)), { force: true });
  return { offers };
}
