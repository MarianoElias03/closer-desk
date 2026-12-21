import { error } from '@sveltejs/kit';
import { db } from '$lib/server/db.js';

// "Download my data": everything in your account as one JSON file. Your own account only (not while an
// admin is viewing someone else's). Leaves out sign-ins, connected email accounts, access keys and any
// saved API keys or secrets. Recordings are listed with their transcripts, not the audio itself.
const SECRET = /(key|secret|token|password)/i;

export function GET({ locals }) {
  if (locals.user.viewAs) error(403, 'Download your data from your own account, not while viewing someone else');
  const U = locals.user.id;
  const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const rows = (t, where, ...args) => (has(t) ? db.prepare(`SELECT * FROM ${t} WHERE ${where}`).all(...args) : []);
  const json = (v) => {
    if (typeof v !== 'string' || !/^[[{]/.test(v)) return v;
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  };
  const tidy = (list, drop = []) => list.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !drop.includes(k)).map(([k, v]) => [k, json(v)])));

  const offers = rows('offers', 'user_id = ?', U);
  const offerIds = offers.map((o) => o.id);
  const inOffers = `offer_id IN (${offerIds.map(() => '?').join(',') || 'NULL'})`;
  const calls = rows('calls', inOffers, ...offerIds);
  const callIds = calls.map((c) => c.id);
  const inCalls = `call_id IN (${callIds.map(() => '?').join(',') || 'NULL'})`;
  const leads = rows('leads', inOffers, ...offerIds);
  const leadIds = leads.map((l) => l.id);
  const inLeads = `lead_id IN (${leadIds.map(() => '?').join(',') || 'NULL'})`;
  const dialIds = rows('lead_dials', inLeads, ...leadIds).map((d) => `dial:${d.id}`);

  const out = {
    exported_at: new Date().toISOString(),
    account: { username: locals.user.username, name: locals.user.name || undefined, email: locals.user.email || undefined },
    offers: tidy(offers, ['user_id']),
    settings: rows('settings', 'key LIKE ?', `u:${U}:%`)
      .map((r) => ({ key: r.key.slice(`u:${U}:`.length), value: json(r.value) }))
      .filter((r) => !SECRET.test(r.key)),
    calls: tidy(calls),
    call_reviews: tidy(rows('call_reviews', inCalls, ...callIds)),
    guest_reviews: tidy(rows('guest_reviews', inCalls, ...callIds)),
    recording_notes: tidy(rows('call_notes', inCalls, ...callIds)),
    recordings: tidy(
      [...rows('call_files', inCalls, ...callIds), ...rows('call_files', `call_id IN (${dialIds.map(() => '?').join(',') || 'NULL'})`, ...dialIds)],
      ['file', 'tr_error', 'tr_progress']
    ),
    leads: tidy(leads),
    lead_history: tidy(rows('lead_dials', inLeads, ...leadIds)),
    lead_updates: tidy(rows('lead_activity', inLeads, ...leadIds)),
    pre_call_answers: tidy(rows('lead_precall_values', inLeads, ...leadIds)),
    dm_leads: tidy(rows('dm_leads', inOffers, ...offerIds)),
    closing_days: tidy(rows('close_days', inOffers, ...offerIds)),
    dialling_days: tidy(rows('sdr_days', inOffers, ...offerIds)),
    dm_days: tidy(rows('dm_days', inOffers, ...offerIds)),
    month_notes: tidy(rows('month_meta', inOffers, ...offerIds)),
    work_sessions: tidy(rows('work_sessions', inOffers, ...offerIds)),
    automations: tidy(rows('automations', 'user_id = ?', U), ['user_id', 'dial_cursor', 'lead_cursor', 'call_cursor']),
    tasks: tidy(rows('lead_tasks', 'user_id = ?', U), ['user_id']),
    email_templates: tidy(rows('email_templates', 'user_id = ?', U), ['user_id']).map((t) => ({ ...t, files: rows('call_files', 'call_id = ?', `tpl:${t.id}`).map((f) => f.name) })),
    fathom_recordings: tidy(rows('fathom', 'user_id = ?', U), ['user_id'])
  };
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(out, null, 1), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="closer-desk-${String(locals.user.username).replace(/[^\w-]/g, '')}-${day}.json"`,
      'cache-control': 'private, no-store'
    }
  });
}
