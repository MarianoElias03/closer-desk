import crypto from 'node:crypto';
import { db, asUser, currentUser, ownOffers, phoneKey, setConsent, getSettings } from '../db.js';
import { dayKey } from '../../time.js';
import { saveFile, removeFile } from '../callFiles.js';
import { transcribeOn, queueTranscript } from '../transcribe.js';
import { pushAll } from '../push.js';
import { logError } from '../admin.js';
import { e164 } from './util.js';
import aircall from './aircall.js';
import justcall from './justcall.js';
import dialpad from './dialpad.js';
import zoomphone from './zoomphone.js';

/**
 * Phone systems (Aircall, JustCall, Dialpad, Zoom Phone) behind one shape. Each account installs at most
 * one. What it brings, where the provider allows it:
 * - calls from inside Closer Desk (their dialer, opened by any Call button)
 * - every call logged on the lead with that number, with its length and recording (transcribed like an
 *   uploaded one); the outcome is still yours to pick, and a call you log on the dial pad straight after
 *   joins up with it instead of showing twice
 * - texts from your business number, sent and received in the Inbox and on the lead's history
 * - "STOP" in a text switches the lead's SMS consent off
 * Deliveries come to /api/hooks/phone?k=<this install's secret token>.
 */
export const PROVIDERS = { aircall, justcall, dialpad, zoomphone };

db.exec(`
CREATE TABLE IF NOT EXISTS integrations (
  user_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  config TEXT NOT NULL DEFAULT '{}',
  meta TEXT NOT NULL DEFAULT '{}',
  secret TEXT,
  hook_token TEXT UNIQUE,
  account TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);
CREATE TABLE IF NOT EXISTS phone_sms (
  user_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  ext_id TEXT NOT NULL,
  our_number TEXT NOT NULL DEFAULT '',
  peer TEXT NOT NULL,
  peer_key TEXT,
  from_me INTEGER NOT NULL DEFAULT 0,
  text TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL,
  PRIMARY KEY (user_id, provider, ext_id)
);
CREATE INDEX IF NOT EXISTS phone_sms_peer ON phone_sms(user_id, peer, at);
CREATE TABLE IF NOT EXISTS phone_sms_reads (
  user_id INTEGER NOT NULL,
  peer TEXT NOT NULL,
  read_at TEXT,
  PRIMARY KEY (user_id, peer)
);
CREATE TABLE IF NOT EXISTS phone_calls (
  user_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  ext_id TEXT NOT NULL,
  peer TEXT NOT NULL DEFAULT '',
  direction TEXT,
  duration INTEGER NOT NULL DEFAULT 0,
  at TEXT NOT NULL,
  dial_id INTEGER,
  recording INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, provider, ext_id)
);
`);

const uid = () => {
  const u = currentUser();
  if (u == null) throw new Error('Not signed in');
  return u;
};
const row = (userId, key) => db.prepare('SELECT * FROM integrations WHERE user_id = ? AND key = ?').get(userId, key);
const parse = (r) => (r ? { ...r, config: JSON.parse(r.config || '{}'), meta: JSON.parse(r.meta || '{}') } : null);
// does this install get deliveries? (Zoom Phone only once its app's details are in)
const hooked = (a, config) => (a.usesWebhook ? a.usesWebhook(config) : true);
export const hookUrlFor = (origin, token) => `${origin.replace(/\/$/, '')}/api/hooks/phone?k=${token}`;
const origin = () => (process.env.ORIGIN || '').replace(/\/$/, '');

/** This account's phone system, if one is installed. */
export function phoneInstall(userId = currentUser()) {
  if (userId == null) return null;
  const keys = Object.keys(PROVIDERS);
  const r = db.prepare(`SELECT * FROM integrations WHERE user_id = ? AND key IN (${keys.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 1`).get(userId, ...keys);
  return parse(r);
}

/** What the browser needs to know (never a secret). */
export function phoneInfo(userId = currentUser()) {
  const p = phoneInstall(userId);
  if (!p) return null;
  const a = PROVIDERS[p.key];
  return { key: p.key, name: a.name, dialer: a.caps.dialer, sms: a.caps.sms, calls: a.caps.calls && hooked(a, p.config), account: p.account, numbers: (p.meta.numbers || []).map((n) => n.number).filter(Boolean) };
}

/** Install (or update) a phone system: check the keys, register webhooks, keep it. Replaces another phone system. */
export async function installPhone(key, fields = {}, siteOrigin = origin()) {
  const userId = uid();
  const a = PROVIDERS[key];
  if (!a) throw new Error('Unknown phone system');
  const cur = parse(row(userId, key));
  const config = {};
  for (const f of a.fields) {
    const v = String(fields[f.key] ?? '').trim();
    // a blank secret keeps the saved one
    config[f.key] = v || cur?.config?.[f.key] || '';
    if (!config[f.key] && !f.optional) throw new Error(`Add the ${f.label}`);
  }
  // tidy the old webhook before making a new one
  if (cur) await a.disconnect(cur.config, cur.meta).catch(() => {});
  const token = crypto.randomBytes(24).toString('base64url');
  const res = await a.connect(config, hookUrlFor(siteOrigin, token));
  // one phone system at a time
  for (const other of Object.keys(PROVIDERS).filter((k) => k !== key)) if (row(userId, other)) await removePhone(other);
  db.prepare(
    `INSERT INTO integrations(user_id, key, config, meta, secret, hook_token, account, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, key) DO UPDATE SET config = excluded.config, meta = excluded.meta, secret = excluded.secret, hook_token = excluded.hook_token, account = excluded.account`
  ).run(userId, key, JSON.stringify(config), JSON.stringify({ ...res.meta, numbers: res.numbers }), res.secret || null, token, res.account || a.name, new Date().toISOString());
  return { account: res.account, numbers: res.numbers.length, hookUrl: a.caps.autoWebhook || !hooked(a, config) ? null : hookUrlFor(siteOrigin, token) };
}

/** Remove: the provider's webhook goes (best effort), then the keys and every call and text kept from it. */
export async function removePhone(key, userId = uid()) {
  const cur = parse(row(userId, key));
  if (!cur) return;
  await PROVIDERS[key]?.disconnect(cur.config, cur.meta).catch(() => {});
  db.transaction(() => {
    db.prepare('DELETE FROM integrations WHERE user_id = ? AND key = ?').run(userId, key);
    db.prepare('DELETE FROM phone_sms WHERE user_id = ? AND provider = ?').run(userId, key);
    db.prepare('DELETE FROM phone_calls WHERE user_id = ? AND provider = ?').run(userId, key);
    if (!db.prepare('SELECT 1 FROM phone_sms WHERE user_id = ?').get(userId)) db.prepare('DELETE FROM phone_sms_reads WHERE user_id = ?').run(userId);
  })();
}

/** The webhook URL to paste, for providers whose webhooks are set in their own dashboard. */
export function manualHookUrl(key, siteOrigin = origin()) {
  const r = parse(row(uid(), key));
  return r && !PROVIDERS[key].caps.autoWebhook && hooked(PROVIDERS[key], r.config) ? hookUrlFor(siteOrigin, r.hook_token) : null;
}

// ---------- leads by number ----------

function leadsFor(number) {
  const k = phoneKey(number);
  if (!k) return [];
  return db.prepare(`SELECT id, offer_id, contact, business, phone, dnc FROM leads WHERE phone_key = ? AND ${ownOffers()} ORDER BY updated_at DESC, id DESC`).all(k);
}
const leadName = (l) => (l ? l.contact || l.business || l.phone : '');
const blocksSms = (l) => String(l?.dnc || '').split(',').includes('sms');

// ---------- deliveries ----------

/**
 * One delivery to /api/hooks/phone. Saves straight away; recordings and notifications follow. Returns what
 * to answer with when the provider wants more than a 200 (Zoom's URL check), else null.
 */
export function receiveHook(token, raw, headers, siteOrigin = origin()) {
  const inst = parse(db.prepare('SELECT * FROM integrations WHERE hook_token = ?').get(String(token || '')));
  if (!inst || !PROVIDERS[inst.key]) throw Object.assign(new Error('Unknown webhook'), { status: 404 });
  const reply = PROVIDERS[inst.key].reply?.(raw, headers, inst);
  if (reply) return reply;
  const events = PROVIDERS[inst.key].parse(raw, headers, inst, hookUrlFor(siteOrigin, token));
  const later = [];
  asUser(inst.user_id, () => {
    for (const ev of events) {
      if (ev.kind === 'call') ingestCall(inst, ev, later);
      if (ev.kind === 'sms') ingestSms(inst, ev, later);
    }
  });
  if (later.length)
    setTimeout(() => {
      asUser(inst.user_id, async () => {
        for (const job of later) await job().catch((e) => logError(e, { userId: inst.user_id, path: `/api/hooks/phone (${inst.key})` }));
      });
    }, 0);
  return null;
}

const fmtDur = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

function ingestCall(inst, ev, later) {
  const a = PROVIDERS[inst.key];
  const userId = inst.user_id;
  const seen = db.prepare('SELECT * FROM phone_calls WHERE user_id = ? AND provider = ? AND ext_id = ?').get(userId, inst.key, ev.id);
  let dialId = seen?.dial_id ?? null;
  if (!seen) {
    const lead = leadsFor(ev.peer)[0];
    if (lead) {
      const tz = getSettings().timezone;
      const extId = `${inst.key}:call:${ev.id}`;
      const end = Date.parse(ev.at) + (ev.duration || 0) * 1000;
      const label = `${a.name} ${ev.direction === 'inbound' ? 'call in' : 'call'} · ${fmtDur(ev.duration || 0)}`;
      // a call you already logged on the dial pad around then: that entry gets the recording
      const mine = db
        .prepare("SELECT id FROM lead_dials WHERE lead_id = ? AND channel = 'call' AND ext_id IS NULL AND counted = 1 AND at BETWEEN ? AND ? ORDER BY at DESC LIMIT 1")
        .get(lead.id, new Date(Date.parse(ev.at) - 10 * 60e3).toISOString(), new Date(end + 30 * 60e3).toISOString());
      if (mine) {
        db.prepare("UPDATE lead_dials SET ext_id = ?, label = CASE WHEN label = '' THEN ? ELSE label END WHERE id = ?").run(extId, label, mine.id);
        dialId = mine.id;
      } else {
        dialId = Number(
          db
            .prepare("INSERT INTO lead_dials(lead_id, offer_id, date, outcome, channel, label, note, counted, ext_id, at) VALUES(?, ?, ?, NULL, 'call', ?, '', 0, ?, ?)")
            .run(lead.id, lead.offer_id, dayKey(ev.at, tz), label, extId, ev.at).lastInsertRowid
        );
      }
      db.prepare('UPDATE leads SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), lead.id);
    }
    db.prepare('INSERT INTO phone_calls(user_id, provider, ext_id, peer, direction, duration, at, dial_id) VALUES(?, ?, ?, ?, ?, ?, ?, ?)').run(
      userId, inst.key, ev.id, ev.peer || '', ev.direction, ev.duration || 0, ev.at, dialId
    );
  }
  // the recording (once), onto the lead's history entry, where it's transcribed like an upload
  if (ev.recordingUrl && dialId && !seen?.recording) {
    db.prepare('UPDATE phone_calls SET recording = 1 WHERE user_id = ? AND provider = ? AND ext_id = ?').run(userId, inst.key, ev.id);
    later.push(async () => {
      try {
        const r = await fetch(ev.recordingUrl, { headers: ev.recordingAuth && a.recordingHeaders ? await a.recordingHeaders(inst.config) : {}, signal: AbortSignal.timeout(120000) });
        if (!r.ok || !r.body) throw new Error(`${a.name} recording: HTTP ${r.status}`);
        const type = r.headers.get('content-type') || 'audio/mpeg';
        const ext = /wav/.test(type) ? 'wav' : /mp4|m4a/.test(type) ? 'm4a' : 'mp3';
        const f = await saveFile(`dial:${dialId}`, `${a.name} call ${ev.at.slice(0, 10)}.${ext}`, type, r.body, Number(r.headers.get('content-length')) || 0);
        // not audio after all (a login page, say): drop it, so a later delivery can try again
        if (f.kind === 'file') {
          removeFile(`dial:${dialId}`, f.id);
          throw new Error(`${a.name} recording link didn't give audio`);
        }
        // transcribed (and so scored) like a recording you upload; over the month's hours it's just kept
        if (transcribeOn()) {
          try {
            queueTranscript(`dial:${dialId}`, f.id);
          } catch (e) {
            console.error('[phone] transcript', e.message);
          }
        }
      } catch (e) {
        db.prepare('UPDATE phone_calls SET recording = 0 WHERE user_id = ? AND provider = ? AND ext_id = ?').run(userId, inst.key, ev.id);
        throw e;
      }
    });
  }
}

const STOP = /^\s*(stop|unsubscribe|stopall|cancel|end|quit|opt ?out)\s*[.!]*\s*$/i;

function saveSms(inst, ev) {
  const peer = e164(ev.peer);
  if (!peer || !ev.id) return false;
  const r = db
    .prepare('INSERT OR IGNORE INTO phone_sms(user_id, provider, ext_id, our_number, peer, peer_key, from_me, text, at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(inst.user_id, inst.key, ev.id, ev.ours || '', peer, phoneKey(peer), ev.direction === 'outbound' ? 1 : 0, String(ev.text || '').slice(0, 4000), ev.at);
  if (!r.changes) return false;
  // onto the history of the lead(s) with that number
  const tz = getSettings().timezone;
  for (const l of leadsFor(peer)) {
    db.prepare("INSERT INTO lead_dials(lead_id, offer_id, date, outcome, channel, label, note, counted, ext_id, at) VALUES(?, ?, ?, NULL, 'sms', ?, ?, 0, ?, ?)").run(
      l.id, l.offer_id, dayKey(ev.at, tz), ev.direction === 'outbound' ? 'Text sent' : 'Text received', String(ev.text || '').slice(0, 4000), `${inst.key}:sms:${ev.id}`, ev.at
    );
    db.prepare('UPDATE leads SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), l.id);
  }
  return true;
}

function ingestSms(inst, ev, later) {
  if (!saveSms(inst, ev)) return;
  const peer = e164(ev.peer);
  if (ev.direction === 'outbound') {
    db.prepare('INSERT INTO phone_sms_reads(user_id, peer, read_at) VALUES(?, ?, ?) ON CONFLICT(user_id, peer) DO UPDATE SET read_at = excluded.read_at').run(inst.user_id, peer, new Date().toISOString());
    return;
  }
  const leads = leadsFor(peer);
  // "STOP": they don't want texts any more
  if (STOP.test(ev.text || '')) for (const l of leads) if (!blocksSms(l)) setConsent(l.offer_id, l.id, { block: ['sms'], note: `Replied "${String(ev.text).trim()}" to a text` });
  const who = leadName(leads[0]) || peer;
  later.push(() => pushAll({ title: `Text from ${who}`, body: String(ev.text || '').slice(0, 140), url: `/inbox?tab=sms&with=${encodeURIComponent(peer)}`, tag: `sms-${peer}` }));
}

// ---------- the Inbox ----------

export function smsThreads() {
  const userId = uid();
  const rows = db
    .prepare(
      `SELECT s.peer, max(s.at) AS last_at, max(CASE WHEN s.from_me = 0 THEN s.at END) AS last_in, r.read_at
       FROM phone_sms s LEFT JOIN phone_sms_reads r ON r.user_id = s.user_id AND r.peer = s.peer
       WHERE s.user_id = ? GROUP BY s.peer ORDER BY last_at DESC LIMIT 200`
    )
    .all(userId);
  const last = db.prepare('SELECT text, from_me FROM phone_sms WHERE user_id = ? AND peer = ? ORDER BY at DESC, rowid DESC LIMIT 1');
  return rows.map((r) => {
    const l = last.get(userId, r.peer);
    const lead = leadsFor(r.peer)[0];
    return {
      peer: r.peer,
      name: leadName(lead) || r.peer,
      lastAt: r.last_at,
      lastText: l?.text || '',
      lastFromMe: !!l?.from_me,
      unread: !!r.last_in && (!r.read_at || r.read_at < r.last_in),
      leadId: lead?.id ?? null,
      leadOffer: lead?.offer_id ?? null
    };
  });
}

export function smsUnread() {
  const u = currentUser();
  if (u == null) return 0;
  return db
    .prepare(
      `SELECT count(DISTINCT s.peer) n FROM phone_sms s LEFT JOIN phone_sms_reads r ON r.user_id = s.user_id AND r.peer = s.peer
       WHERE s.user_id = ? AND s.from_me = 0 AND (r.read_at IS NULL OR s.at > r.read_at)`
    )
    .get(u).n;
}

/** One conversation by number (oldest first). Opening it marks it read. */
export function smsThread(number, { markRead = true } = {}) {
  const userId = uid();
  const peer = e164(number);
  if (!peer) return null;
  const messages = db
    .prepare('SELECT ext_id, from_me, text, at FROM phone_sms WHERE user_id = ? AND peer = ? ORDER BY at, rowid')
    .all(userId, peer)
    .slice(-300)
    .map((m) => ({ id: m.ext_id, fromMe: !!m.from_me, text: m.text, at: m.at }));
  if (markRead && messages.length)
    db.prepare('INSERT INTO phone_sms_reads(user_id, peer, read_at) VALUES(?, ?, ?) ON CONFLICT(user_id, peer) DO UPDATE SET read_at = excluded.read_at').run(userId, peer, new Date().toISOString());
  const leads = leadsFor(peer);
  const p = phoneInstall(userId);
  return {
    peer,
    name: leadName(leads[0]) || peer,
    leadId: leads[0]?.id ?? null,
    messages,
    blocked: leads.some(blocksSms),
    canSend: !!p && PROVIDERS[p.key].caps.sms,
    provider: p ? PROVIDERS[p.key].name : null
  };
}

/** Send a text from your phone system. Refused when the lead said no to texts. */
export async function sendSms(to, text, userId = uid()) {
  const p = phoneInstall(userId);
  if (!p) throw new Error('Add a phone system under Integrations first');
  const a = PROVIDERS[p.key];
  if (!a.caps.sms) throw new Error(`${a.name} can't send texts from Closer Desk`);
  const peer = e164(to);
  if (!peer || peer.length < 9) throw new Error('That phone number doesn’t look right');
  const t = String(text || '').trim();
  if (!t) throw new Error('Write a message first');
  if (t.length > 1600) throw new Error('Texts can be up to 1,600 characters');
  if (asUser(userId, () => leadsFor(peer)).some(blocksSms)) throw new Error('They asked not to get texts. Switch SMS back on in their contact consent if they said otherwise.');
  const sent = await a.sendSms(p.config, p.meta, { from: p.meta.numbers?.[0]?.number, to: peer, text: t });
  const ev = { id: sent.id || `local-${crypto.randomUUID()}`, direction: 'outbound', peer, ours: sent.from || '', text: t, at: new Date().toISOString() };
  asUser(userId, () => saveSms(p, ev));
  db.prepare('INSERT INTO phone_sms_reads(user_id, peer, read_at) VALUES(?, ?, ?) ON CONFLICT(user_id, peer) DO UPDATE SET read_at = excluded.read_at').run(userId, peer, new Date().toISOString());
  return { id: ev.id, fromMe: true, text: t, at: ev.at };
}
