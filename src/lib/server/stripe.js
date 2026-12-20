import crypto from 'node:crypto';
import { db, asUser, currentUser, ownOffers, getSettings, logActivity, getCall, updateCall, closeDayFromCalls } from './db.js';
import { dayKey } from '../time.js';
import { sendLeadEmail } from './leadMail.js';
import { offerAccount } from './calendars.js';
import { sendSms, phoneInfo } from './phone/index.js';
import { pushAll } from './push.js';
import { logError } from './admin.js';

/**
 * Stripe: payment links and invoices sent from a lead, and payments that come back onto it. Each account
 * pastes its own Stripe secret or restricted key (Integrations); connecting registers a webhook on their
 * Stripe account, signed with its own secret. When a lead pays, the payment shows on the lead and the
 * cash on their close becomes the total actually paid (refunds come off), so Closing stays right. Unpaid
 * links and invoices can be chased with reminders by email or text.
 *
 * A restricted key needs write access to: Customers, Invoices, Payment Links, Prices, Products and
 * Webhook Endpoints (and read on Checkout Sessions and Charges).
 */
const BASE = () => (process.env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/$/, '');
export const STRIPE_EVENTS = ['checkout.session.completed', 'invoice.paid', 'invoice.payment_failed', 'invoice.voided', 'invoice.marked_uncollectible', 'charge.refunded'];

db.exec(`
CREATE TABLE IF NOT EXISTS stripe_payments (
  user_id INTEGER NOT NULL,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  lead_id INTEGER,
  offer_id INTEGER,
  description TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'aud',
  url TEXT,
  pdf TEXT,
  number TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  paid INTEGER NOT NULL DEFAULT 0,
  refunded INTEGER NOT NULL DEFAULT 0,
  intent TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT,
  due_at TEXT,
  reminders INTEGER NOT NULL DEFAULT 0,
  reminded_at TEXT,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS stripe_payments_lead ON stripe_payments(lead_id);
CREATE TABLE IF NOT EXISTS stripe_events (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL
);
`);

const uid = () => {
  const u = currentUser();
  if (u == null) throw new Error('Not signed in');
  return u;
};
const row = (userId) => db.prepare("SELECT * FROM integrations WHERE user_id = ? AND key = 'stripe'").get(userId);
const parse = (r) => (r ? { ...r, config: JSON.parse(r.config || '{}'), meta: JSON.parse(r.meta || '{}') } : null);
export const stripeInstall = (userId = currentUser()) => (userId == null ? null : parse(row(userId)));
export const DEFAULT_REMINDERS = { on: false, after: 3, every: 3, max: 3, channel: 'email' };
export const reminderSettings = (inst = stripeInstall()) => ({ ...DEFAULT_REMINDERS, ...(inst?.meta?.reminders || {}) });

/** Stripe's form encoding, nested keys included (a[b][0][c]=...). */
function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj || {})) {
    if (v == null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}
async function stripe(key, method, path, params) {
  const body = method === 'GET' || method === 'DELETE' ? null : form(params);
  const q = method === 'GET' && params ? `?${form(params)}` : '';
  const r = await fetch(`${BASE()}/v1${path}${q}`, {
    method,
    headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), 'stripe-version': '2024-06-20' },
    body,
    signal: AbortSignal.timeout(20000)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error('[stripe]', method, path, r.status, JSON.stringify(j).slice(0, 400));
    throw Object.assign(new Error(`Stripe: ${j.error?.message || `HTTP ${r.status}`}`), { status: r.status, code: j.error?.code, param: j.error?.param });
  }
  return j;
}

// ---------- connecting ----------

export async function installStripe(fields, hookUrlFor) {
  const userId = uid();
  const cur = stripeInstall(userId);
  const key = String(fields.secretKey || '').trim() || cur?.config.secretKey || '';
  if (!/^(sk|rk)_(live|test)_\w+/.test(key)) throw new Error('Paste a Stripe secret key (sk_…) or restricted key (rk_…)');
  const currency = (String(fields.currency || '').trim() || cur?.config.currency || 'aud').toLowerCase();
  if (!/^[a-z]{3}$/.test(currency)) throw new Error('Currency is a 3-letter code, e.g. AUD');
  // the key works, and can see webhooks
  await stripe(key, 'GET', '/webhook_endpoints', { limit: 1 });
  if (cur?.meta.endpointId) await stripe(cur.config.secretKey, 'DELETE', `/webhook_endpoints/${cur.meta.endpointId}`).catch(() => {});
  const token = crypto.randomBytes(24).toString('base64url');
  const ep = await stripe(key, 'POST', '/webhook_endpoints', { url: hookUrlFor(token), enabled_events: STRIPE_EVENTS, description: 'Closer Desk' });
  const meta = { endpointId: ep.id, reminders: cur?.meta.reminders || DEFAULT_REMINDERS, live: key.includes('_live_') };
  db.prepare(
    `INSERT INTO integrations(user_id, key, config, meta, secret, hook_token, account, created_at) VALUES(?, 'stripe', ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, key) DO UPDATE SET config = excluded.config, meta = excluded.meta, secret = excluded.secret, hook_token = excluded.hook_token, account = excluded.account`
  ).run(userId, JSON.stringify({ secretKey: key, currency }), JSON.stringify(meta), ep.secret, token, meta.live ? 'Live mode' : 'Test mode', new Date().toISOString());
  return { account: meta.live ? 'Live mode' : 'Test mode' };
}

export async function removeStripe(userId = uid()) {
  const cur = stripeInstall(userId);
  if (!cur) return;
  if (cur.meta.endpointId) await stripe(cur.config.secretKey, 'DELETE', `/webhook_endpoints/${cur.meta.endpointId}`).catch(() => {});
  db.prepare("DELETE FROM integrations WHERE user_id = ? AND key = 'stripe'").run(userId);
  db.prepare('DELETE FROM stripe_payments WHERE user_id = ?').run(userId);
}

export function saveReminders(o) {
  const inst = stripeInstall(uid());
  if (!inst) throw new Error('Add Stripe first');
  const clamp = (v, a, b, d) => Math.min(b, Math.max(a, Math.round(Number(v)) || d));
  const reminders = { on: !!o.on, after: clamp(o.after, 1, 60, 3), every: clamp(o.every, 1, 60, 3), max: clamp(o.max, 1, 10, 3), channel: o.channel === 'sms' ? 'sms' : 'email' };
  db.prepare("UPDATE integrations SET meta = ? WHERE user_id = ? AND key = 'stripe'").run(JSON.stringify({ ...inst.meta, reminders }), inst.user_id);
  return reminders;
}

// ---------- payments on a lead ----------

const leadRow = (id) => db.prepare(`SELECT * FROM leads WHERE id = ? AND ${ownOffers()}`).get(Number(id));
const firstName = (l) => String(l?.contact || '').trim().split(/\s+/)[0]?.replace(/^@/, '') || 'there';
const fmt = (cents, cur) => new Intl.NumberFormat('en-AU', { style: 'currency', currency: cur.toUpperCase() }).format(cents / 100);

const shape = (p) => ({
  id: p.id,
  kind: p.kind,
  description: p.description,
  amount: p.amount / 100,
  currency: p.currency,
  label: fmt(p.amount, p.currency),
  url: p.url,
  pdf: p.pdf,
  number: p.number,
  status: p.status,
  paid: p.paid / 100,
  refunded: p.refunded / 100,
  createdAt: p.created_at,
  paidAt: p.paid_at,
  dueAt: p.due_at,
  reminders: p.reminders,
  remindedAt: p.reminded_at
});
export const leadPayments = (leadId) =>
  leadRow(leadId) ? db.prepare('SELECT * FROM stripe_payments WHERE user_id = ? AND lead_id = ? ORDER BY created_at DESC').all(uid(), Number(leadId)).map(shape) : [];

/** Cash actually paid for a lead through Stripe (refunds taken off), in dollars. */
export function paidTotal(leadId) {
  const r = db.prepare('SELECT sum(paid - refunded) c FROM stripe_payments WHERE lead_id = ?').get(Number(leadId));
  return (r?.c || 0) / 100;
}

/** Ask a lead to pay: a payment link (sent by text or email, or copied) or a Stripe invoice (Stripe emails it). */
export async function requestPayment(leadId, { kind = 'link', amount, description, dueDays = 7, send = 'none' }) {
  const userId = uid();
  const inst = stripeInstall(userId);
  if (!inst) throw new Error('Add Stripe under Integrations first');
  const lead = leadRow(leadId);
  if (!lead) throw new Error('Lead not found');
  const cents = Math.round(Number(amount) * 100);
  if (!(cents >= 50)) throw new Error('Enter an amount of at least $0.50');
  const desc = String(description || '').trim().slice(0, 200) || 'Payment';
  const key = inst.config.secretKey;
  const cur = inst.config.currency;
  const meta = { cd_lead: String(lead.id), cd_user: String(userId) };
  const now = new Date().toISOString();
  let p;
  if (kind === 'invoice') {
    if (!lead.email) throw new Error('Add their email to the lead first: Stripe emails the invoice');
    const found = await stripe(key, 'GET', '/customers', { email: lead.email, limit: 1 });
    const customer = found.data?.[0] || (await stripe(key, 'POST', '/customers', { email: lead.email, name: lead.contact || lead.business || undefined, phone: lead.phone || undefined, metadata: meta }));
    const days = Math.min(90, Math.max(0, Math.round(Number(dueDays)) || 7));
    const inv = await stripe(key, 'POST', '/invoices', { customer: customer.id, collection_method: 'send_invoice', days_until_due: days, currency: cur, description: desc, metadata: meta, auto_advance: 'true' });
    await stripe(key, 'POST', '/invoiceitems', { customer: customer.id, invoice: inv.id, amount: cents, currency: cur, description: desc });
    await stripe(key, 'POST', `/invoices/${inv.id}/finalize`, {});
    const sent = await stripe(key, 'POST', `/invoices/${inv.id}/send`, {});
    p = { id: inv.id, kind: 'invoice', url: sent.hosted_invoice_url, pdf: sent.invoice_pdf, number: sent.number, due: sent.due_date ? new Date(sent.due_date * 1000).toISOString() : null };
  } else {
    const price = await stripe(key, 'POST', '/prices', { currency: cur, unit_amount: cents, product_data: { name: desc } });
    const base = { line_items: [{ price: price.id, quantity: 1 }], metadata: meta, payment_intent_data: { metadata: meta } };
    // one payment per link
    const link = await stripe(key, 'POST', '/payment_links', { ...base, restrictions: { completed_sessions: { limit: 1 } } }).catch((e) =>
      e.param?.startsWith('restrictions') ? stripe(key, 'POST', '/payment_links', base) : Promise.reject(e)
    );
    p = { id: link.id, kind: 'link', url: link.url, pdf: null, number: null, due: null };
  }
  db.prepare(
    'INSERT INTO stripe_payments(user_id, id, kind, lead_id, offer_id, description, amount, currency, url, pdf, number, status, created_at, due_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, p.id, p.kind, lead.id, lead.offer_id, desc, cents, cur, p.url, p.pdf, p.number, 'open', now, p.due);
  logActivity(lead.id, 'payment', `${p.kind === 'invoice' ? `Invoice ${p.number || ''} sent` : 'Payment link made'}: ${fmt(cents, cur)} for ${desc}`.replace('  ', ' '), { detail: p.url || '' });
  let sentBy = p.kind === 'invoice' ? 'email' : null;
  if (p.kind === 'link' && send !== 'none') {
    await deliver(lead, send, `Hi ${firstName(lead)}, here's the link to pay ${fmt(cents, cur)} for ${desc}: ${p.url}`, `Payment for ${desc}`);
    sentBy = send;
  }
  return { payment: shape(db.prepare('SELECT * FROM stripe_payments WHERE user_id = ? AND id = ?').get(userId, p.id)), sentBy };
}

/** A message to the lead by email (from the offer's account) or text (the phone system). */
async function deliver(lead, channel, text, subject) {
  if (channel === 'sms') {
    if (!lead.phone) throw new Error('The lead has no phone number');
    if (!phoneInfo()?.sms) throw new Error('Add a phone system that can text (Integrations) to send by text');
    await sendSms(lead.phone, text);
    return;
  }
  const from = offerAccount(lead.offer_id);
  if (!from) throw new Error("This offer has no email account to send from. Pick one in Settings > Account for this offer.");
  if (!lead.email) throw new Error('The lead has no email address');
  await sendLeadEmail(lead.offer_id, lead.id, { from, to: lead.email, subject, message: text });
}

/** Chase an unpaid link or invoice now (or from the reminder timer). */
export async function remind(id, channel = null) {
  const userId = uid();
  const p = db.prepare('SELECT * FROM stripe_payments WHERE user_id = ? AND id = ?').get(userId, String(id));
  if (!p || !p.lead_id) throw new Error('Payment not found');
  if (p.status !== 'open' && p.status !== 'failed') throw new Error('That one is already settled');
  const lead = leadRow(p.lead_id);
  if (!lead) throw new Error('The lead is gone');
  const ch = channel || reminderSettings().channel;
  const due = p.due_at ? `, due ${new Date(p.due_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}` : '';
  await deliver(lead, ch, `Hi ${firstName(lead)}, just a reminder about your payment of ${fmt(p.amount, p.currency)} for ${p.description}${due}. You can pay here: ${p.url}`, `Reminder: payment for ${p.description}`);
  const now = new Date().toISOString();
  db.prepare('UPDATE stripe_payments SET reminders = reminders + 1, reminded_at = ? WHERE user_id = ? AND id = ?').run(now, userId, p.id);
  logActivity(lead.id, 'payment', `Payment reminder sent by ${ch === 'sms' ? 'text' : 'email'}: ${fmt(p.amount, p.currency)} for ${p.description}`);
  return shape(db.prepare('SELECT * FROM stripe_payments WHERE user_id = ? AND id = ?').get(userId, p.id));
}

/** Stop asking: deactivate the link, or void the invoice. */
export async function cancelPayment(id) {
  const userId = uid();
  const inst = stripeInstall(userId);
  const p = db.prepare('SELECT * FROM stripe_payments WHERE user_id = ? AND id = ?').get(userId, String(id));
  if (!p || !inst) throw new Error('Payment not found');
  if (p.status === 'paid') throw new Error('It’s already paid. Refund it in Stripe if needed.');
  if (p.kind === 'invoice') await stripe(inst.config.secretKey, 'POST', `/invoices/${p.id}/void`, {});
  else await stripe(inst.config.secretKey, 'POST', `/payment_links/${p.id}`, { active: 'false' });
  db.prepare("UPDATE stripe_payments SET status = 'void' WHERE user_id = ? AND id = ?").run(userId, p.id);
  if (p.lead_id) logActivity(p.lead_id, 'payment', `${p.kind === 'invoice' ? 'Invoice voided' : 'Payment link switched off'}: ${fmt(p.amount, p.currency)} for ${p.description}`);
}

// ---------- the webhook ----------

/** Stripe-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "t.body")>, within 10 minutes. */
function verify(raw, header, secret) {
  const parts = Object.fromEntries(String(header || '').split(',').map((kv) => kv.split('=')).filter((x) => x.length === 2).map(([k, v]) => [k, v]));
  const sigs = String(header || '').split(',').filter((x) => x.startsWith('v1=')).map((x) => x.slice(3));
  const t = Number(parts.t);
  if (!secret || !t || !sigs.length || Math.abs(Date.now() / 1000 - t) > 600) return false;
  const want = crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
  return sigs.some((s) => s.length === want.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want)));
}

/** A lead by email or phone, for payments made outside Closer Desk (a link made in Stripe, say). */
function leadByContact(email, phone) {
  const e = String(email || '').trim().toLowerCase();
  if (e) {
    const l = db.prepare(`SELECT id, offer_id FROM leads WHERE lower(email) = ? AND ${ownOffers()} ORDER BY updated_at DESC LIMIT 1`).get(e);
    if (l) return l;
  }
  const d = String(phone || '').replace(/\D/g, '');
  if (d.length >= 8) return db.prepare(`SELECT id, offer_id FROM leads WHERE phone_key = ? AND ${ownOffers()} ORDER BY updated_at DESC LIMIT 1`).get(d.slice(-9)) || null;
  return null;
}

export function receiveStripe(token, raw, header) {
  const inst = parse(db.prepare("SELECT * FROM integrations WHERE key = 'stripe' AND hook_token = ?").get(String(token || '')));
  if (!inst) throw Object.assign(new Error('Unknown webhook'), { status: 404 });
  if (!verify(raw, header, inst.secret)) throw Object.assign(new Error('Stripe: signature did not match'), { status: 401 });
  const ev = JSON.parse(raw);
  // Stripe retries: each event once
  if (db.prepare('INSERT OR IGNORE INTO stripe_events(id, at) VALUES(?, ?)').run(String(ev.id), new Date().toISOString()).changes === 0) return 'seen';
  return asUser(inst.user_id, () => handle(inst, ev));
}

function handle(inst, ev) {
  const o = ev.data?.object || {};
  const userId = inst.user_id;
  const get = (id) => db.prepare('SELECT * FROM stripe_payments WHERE user_id = ? AND id = ?').get(userId, String(id || ''));
  const now = new Date().toISOString();
  let p = null;
  if (ev.type === 'checkout.session.completed' && o.payment_status === 'paid') {
    p = get(o.payment_link);
    if (!p && o.payment_link) {
      // a link made in Stripe itself: onto the lead with that email or phone
      const l = leadByContact(o.customer_details?.email, o.customer_details?.phone);
      db.prepare('INSERT OR IGNORE INTO stripe_payments(user_id, id, kind, lead_id, offer_id, description, amount, currency, status, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        userId, o.payment_link, 'link', l?.id ?? null, l?.offer_id ?? null, 'Stripe payment link', o.amount_total || 0, o.currency || inst.config.currency, 'open', now
      );
      p = get(o.payment_link);
    }
    if (p) db.prepare("UPDATE stripe_payments SET status = 'paid', paid = paid + ?, intent = ?, paid_at = ? WHERE user_id = ? AND id = ?").run(o.amount_total || 0, o.payment_intent || null, now, userId, p.id);
  } else if (ev.type === 'invoice.paid') {
    p = get(o.id);
    if (!p) {
      const l = leadByContact(o.customer_email, o.customer_phone);
      db.prepare('INSERT OR IGNORE INTO stripe_payments(user_id, id, kind, lead_id, offer_id, description, amount, currency, url, pdf, number, status, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        userId, o.id, 'invoice', l?.id ?? null, l?.offer_id ?? null, o.description || `Invoice ${o.number || ''}`.trim(), o.amount_due || 0, o.currency || inst.config.currency, o.hosted_invoice_url || null, o.invoice_pdf || null, o.number || null, 'open', now
      );
      p = get(o.id);
    }
    db.prepare("UPDATE stripe_payments SET status = 'paid', paid = ?, intent = ?, paid_at = ?, pdf = COALESCE(?, pdf) WHERE user_id = ? AND id = ?").run(o.amount_paid || 0, o.payment_intent || null, now, o.invoice_pdf || null, userId, p.id);
  } else if (ev.type === 'invoice.payment_failed') {
    p = get(o.id);
    if (p) db.prepare("UPDATE stripe_payments SET status = 'failed' WHERE user_id = ? AND id = ?").run(userId, p.id);
  } else if (ev.type === 'invoice.voided' || ev.type === 'invoice.marked_uncollectible') {
    p = get(o.id);
    if (p) db.prepare("UPDATE stripe_payments SET status = 'void' WHERE user_id = ? AND id = ?").run(userId, p.id);
  } else if (ev.type === 'charge.refunded') {
    p = db.prepare('SELECT * FROM stripe_payments WHERE user_id = ? AND intent = ?').get(userId, String(o.payment_intent || ''));
    if (p) db.prepare("UPDATE stripe_payments SET refunded = ?, status = CASE WHEN ? >= paid THEN 'refunded' ELSE status END WHERE user_id = ? AND id = ?").run(o.amount_refunded || 0, o.amount_refunded || 0, userId, p.id);
  }
  if (!p) return 'ignored';
  p = get(p.id);
  if (!p.lead_id) return 'no lead';
  const money = fmt(ev.type === 'charge.refunded' ? o.amount_refunded || 0 : p.paid, p.currency);
  const words = { 'checkout.session.completed': `Paid ${money} by card`, 'invoice.paid': `Paid invoice ${p.number || ''} (${money})`, 'invoice.payment_failed': `Payment failed on invoice ${p.number || ''}`, 'invoice.voided': 'Invoice voided', 'invoice.marked_uncollectible': 'Invoice marked uncollectible', 'charge.refunded': `Refunded ${money}` }[ev.type];
  logActivity(p.lead_id, 'payment', `${words}: ${p.description}`.replace(/\s+/g, ' '), { detail: p.pdf || p.url || '' });
  if (['checkout.session.completed', 'invoice.paid', 'charge.refunded'].includes(ev.type)) {
    const cash = syncCash(p.lead_id);
    if (ev.type !== 'charge.refunded')
      pushAll({ title: `Payment in: ${fmt(p.paid, p.currency)}`, body: `${p.description}${cash ? '' : ' (not on a close yet)'}`, url: `/leads/${p.lead_id}`, tag: `pay-${p.id}` }).catch(() => 0);
  }
  return 'ok';
}

/**
 * The cash on the lead's close becomes what they've actually paid through Stripe (refunds off), on the
 * close's day. Returns true when there was a close to update.
 */
export function syncCash(leadId) {
  const l = db.prepare('SELECT call_id FROM leads WHERE id = ?').get(Number(leadId));
  const call = l?.call_id ? getCall(l.call_id) : null;
  if (!call || call.outcome !== 'closed') return false;
  const total = paidTotal(leadId);
  if (Math.abs((Number(call.cash) || 0) - total) < 0.005) return true;
  const after = updateCall(call.id, { cash: total });
  closeDayFromCalls(after.offerId, dayKey(after.start, getSettings().timezone));
  return true;
}

// ---------- reminders ----------

export async function remindTick() {
  for (const inst of db.prepare("SELECT i.* FROM integrations i JOIN users u ON u.id = i.user_id WHERE i.key = 'stripe' AND u.disabled = 0").all().map(parse)) {
    const r = reminderSettings(inst);
    if (!r.on) continue;
    await asUser(inst.user_id, async () => {
      const now = Date.now();
      const due = db
        .prepare("SELECT id FROM stripe_payments WHERE user_id = ? AND lead_id IS NOT NULL AND status IN ('open', 'failed') AND reminders < ? AND created_at <= ? AND (reminded_at IS NULL OR reminded_at <= ?)")
        .all(inst.user_id, r.max, new Date(now - r.after * 864e5).toISOString(), new Date(now - r.every * 864e5).toISOString());
      for (const p of due) await remind(p.id, r.channel).catch((e) => logError(e, { userId: inst.user_id, path: 'stripe reminders' }));
    });
  }
}
let timer = null;
export function startStripeReminders() {
  if (timer || process.env.NO_AUTOMATIONS) return;
  timer = setInterval(() => remindTick().catch((e) => console.error('[stripe] reminders', e.message)), 60 * 60e3);
}
