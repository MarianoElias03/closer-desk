import crypto from 'node:crypto';
import { db, asUser, currentUser, ownOffers } from './db.js';
import { pushAll } from './push.js';

/**
 * Instagram DMs for a business or creator account (no Facebook Page needed). One Meta app for the whole
 * site, set in the server's environment. Meta has two ways in, and new apps only get the first:
 * - "API setup with Unified login" (Facebook Login for Business with a configuration):
 *     META_APP_ID, META_APP_SECRET   App settings > Basic
 *     IG_CONFIG_ID                   the Facebook Login for Business configuration made on the Instagram page
 * - "API setup with Instagram login" (older apps):
 *     IG_APP_ID, IG_APP_SECRET       Instagram app ID and secret from that page
 * Both:
 *   IG_WEBHOOK_TOKEN           any long random string; the same one goes in the dashboard's webhook "Verify token"
 *   META_APP_SECRET            Meta signs webhook deliveries with the App Secret (App settings > Basic)
 *   IG_HUMAN_AGENT=1           (optional) only once Meta has approved the Human Agent feature: replies up to 7 days
 * Each user connects their own Instagram account (Settings or Inbox > Connect Instagram). Messages arrive
 * through the webhook at /api/instagram/webhook and are kept here, so the Inbox opens instantly and works
 * across devices. Meta's rule: you can only reply, within 24 hours of their last message (7 days with the
 * approved human agent tag). Nobody can be messaged first from here.
 */

const VERSION = process.env.IG_API_VERSION || 'v27.0';
// tests point these at a fake
const GRAPH = (process.env.IG_GRAPH_BASE || 'https://graph.instagram.com').replace(/\/$/, '');
const OAUTH = (process.env.IG_OAUTH_BASE || 'https://api.instagram.com').replace(/\/$/, '');
const AUTHORIZE = process.env.IG_AUTHORIZE_URL || 'https://www.instagram.com/oauth/authorize';
const SCOPES = 'instagram_business_basic,instagram_business_manage_messages';
// Unified login: Facebook's dialog and Graph API
const FB_GRAPH = (process.env.IG_FB_GRAPH_BASE || 'https://graph.facebook.com').replace(/\/$/, '');
const FB_DIALOG = process.env.IG_FB_DIALOG_URL || `https://www.facebook.com/dialog/oauth`;
const unified = () => !!(process.env.IG_CONFIG_ID && process.env.META_APP_ID && process.env.META_APP_SECRET);
const DAY = 864e5;
export const WINDOW_MS = DAY;
export const AGENT_MS = 7 * DAY;
const humanAgent = () => process.env.IG_HUMAN_AGENT === '1';

db.exec(`
CREATE TABLE IF NOT EXISTS ig_accounts (
  user_id INTEGER PRIMARY KEY,
  ig_id TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  token TEXT NOT NULL,
  token_exp TEXT,
  refreshed_at TEXT,
  connected_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ig_accounts_ig ON ig_accounts(ig_id);
CREATE TABLE IF NOT EXISTS ig_messages (
  user_id INTEGER NOT NULL,
  mid TEXT NOT NULL,
  peer_id TEXT NOT NULL,
  from_me INTEGER NOT NULL DEFAULT 0,
  text TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL,
  PRIMARY KEY (user_id, mid)
);
CREATE INDEX IF NOT EXISTS ig_messages_peer ON ig_messages(user_id, peer_id, at);
CREATE TABLE IF NOT EXISTS ig_peers (
  user_id INTEGER NOT NULL,
  peer_id TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  read_at TEXT,
  PRIMARY KEY (user_id, peer_id)
);
`);

// which way the account was connected: 'ig' (Instagram login) or 'fb' (Unified login)
if (!db.prepare("SELECT 1 FROM pragma_table_info('ig_accounts') WHERE name = 'mode'").get()) db.exec("ALTER TABLE ig_accounts ADD COLUMN mode TEXT NOT NULL DEFAULT 'ig'");

export const igConfigured = () => unified() || !!(process.env.IG_APP_ID && process.env.IG_APP_SECRET);
const uid = () => {
  const u = currentUser();
  if (u == null) throw new Error('Not signed in');
  return u;
};
export const igAccount = (userId = currentUser()) => (userId == null ? null : db.prepare('SELECT * FROM ig_accounts WHERE user_id = ?').get(userId) || null);

/** What the Inbox and Settings show about the connection (never the token). */
export function igStatus() {
  const a = igAccount();
  return { configured: igConfigured(), replyDays: humanAgent() ? 7 : 1, connected: !!a, username: a?.username || '', connectedAt: a?.connected_at || null };
}

// ---------- connecting ----------

export function authorizeUrl(redirectUri, state) {
  if (unified()) {
    const q = new URLSearchParams({
      client_id: process.env.META_APP_ID,
      config_id: process.env.IG_CONFIG_ID,
      redirect_uri: redirectUri,
      response_type: 'code',
      // a system-user-token configuration needs this
      override_default_response_type: 'true',
      state
    });
    return `${FB_DIALOG}?${q}`;
  }
  const q = new URLSearchParams({ client_id: process.env.IG_APP_ID, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES, state, enable_fb_login: 'false' });
  return `${AUTHORIZE}?${q}`;
}

async function readJson(r, what) {
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error || j.error_message) {
    const msg = j.error?.message || j.error_message || `HTTP ${r.status}`;
    console.error(`[instagram] ${what} failed`, r.status, JSON.stringify(j).slice(0, 500));
    throw new Error(`Instagram ${what}: ${msg}`);
  }
  return j;
}

function saveAccount({ igId, username, token, exp, mode }) {
  const now = new Date().toISOString();
  const userId = uid();
  // one Instagram account belongs to one Closer Desk account at a time
  db.prepare('DELETE FROM ig_accounts WHERE ig_id = ? AND user_id != ?').run(igId, userId);
  db.prepare(
    `INSERT INTO ig_accounts(user_id, ig_id, username, token, token_exp, refreshed_at, connected_at, mode) VALUES(?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET ig_id = excluded.ig_id, username = excluded.username, token = excluded.token,
       token_exp = excluded.token_exp, refreshed_at = excluded.refreshed_at, connected_at = excluded.connected_at, mode = excluded.mode`
  ).run(userId, igId, username || '', token, exp, now, now, mode);
  // bring in recent conversations in the background
  importRecent(userId).catch((e) => console.error('[instagram] import', e.message));
  return { username: username || '' };
}

/** Unified login: code -> business system-user token (doesn't expire) -> the Instagram account it was given. */
async function finishUnified(code, redirectUri) {
  const q = new URLSearchParams({ client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET, redirect_uri: redirectUri, code: String(code) });
  const t = await readJson(await fetch(`${FB_GRAPH}/${VERSION}/oauth/access_token?${q}`, { signal: AbortSignal.timeout(20000) }), 'sign-in');
  if (!t.access_token) throw new Error('Instagram sign-in: no token came back');
  const auth = { token: t.access_token, mode: 'fb', igId: null };
  const accts = await graph('GET', '/me/assigned_instagram_accounts', { fields: 'id,username' }, auth);
  const m = accts.data?.[0];
  if (!m?.id) throw new Error('Instagram: no Instagram account was shared. Connect again and pick your Instagram business account.');
  auth.igId = String(m.id);
  // messages for this account come to our webhook (also switchable in the App Dashboard)
  await graph('POST', `/${auth.igId}/subscribed_apps`, { subscribed_fields: 'messages' }, auth).catch((e) => console.error('[instagram] subscribe', e.message));
  return saveAccount({ igId: auth.igId, username: m.username, token: t.access_token, exp: t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null, mode: 'fb' });
}

/** The redirect back from Instagram: code -> short-lived token -> long-lived token -> account -> webhooks on. */
export async function finishConnect(code, redirectUri) {
  if (unified()) return finishUnified(code, redirectUri);
  const body = new URLSearchParams({
    client_id: process.env.IG_APP_ID,
    client_secret: process.env.IG_APP_SECRET,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    code: String(code).replace(/#_$/, '')
  });
  const short = await readJson(await fetch(`${OAUTH}/oauth/access_token`, { method: 'POST', body }), 'sign-in');
  const s = short.data?.[0] || short;
  if (!s.access_token) throw new Error('Instagram sign-in: no token came back');
  if (s.permissions && !String(s.permissions).includes('instagram_business_manage_messages'))
    throw new Error('Instagram sign-in: allow access to messages to use the Inbox');

  const q = new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: process.env.IG_APP_SECRET, access_token: s.access_token });
  const long = await readJson(await fetch(`${GRAPH}/access_token?${q}`), 'sign-in');
  const token = long.access_token;
  const auth = { token, mode: 'ig' };
  const me = await graph('GET', '/me', { fields: 'user_id,username' }, auth);
  const m = me.data?.[0] || me;
  if (!m.user_id) throw new Error('Instagram: could not read your account');

  // messages for this account come to our webhook
  await graph('POST', '/me/subscribed_apps', { subscribed_fields: 'messages' }, auth);
  const exp = new Date(Date.now() + (long.expires_in || 60 * 86400) * 1000).toISOString();
  return saveAccount({ igId: String(m.user_id), username: m.username, token, exp, mode: 'ig' });
}

/** Disconnect: the token and every stored message go. */
export function disconnect(userId = uid()) {
  db.transaction(() => {
    db.prepare('DELETE FROM ig_accounts WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM ig_messages WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM ig_peers WHERE user_id = ?').run(userId);
  })();
}

// ---------- talking to Instagram ----------

// auth: { token, mode: 'ig' | 'fb', igId }. Unified login talks to graph.facebook.com and names the
// Instagram account in the path where Instagram login says /me.
const self = (auth) => (auth.mode === 'fb' ? `/${auth.igId}` : '/me');
async function graph(method, path, params = {}, auth, body) {
  const q = new URLSearchParams({ ...params, access_token: auth.token });
  const r = await fetch(`${auth.mode === 'fb' ? FB_GRAPH : GRAPH}/${VERSION}${path}?${q}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000)
  });
  return readJson(r, method === 'POST' ? 'send' : 'read');
}

/** How to call Instagram for a user's account. Instagram-login tokens last 60 days, so they're refreshed after a week. */
async function tokenFor(userId) {
  const a = igAccount(userId);
  if (!a) throw new Error('Connect Instagram first');
  if (a.mode === 'fb') return { token: a.token, mode: 'fb', igId: a.ig_id };
  const ig = (token) => ({ token, mode: 'ig', igId: a.ig_id });
  const age = Date.now() - Date.parse(a.refreshed_at || a.connected_at);
  if (age > 7 * DAY) {
    try {
      const q = new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: a.token });
      const j = await readJson(await fetch(`${GRAPH}/refresh_access_token?${q}`), 'refresh');
      if (j.access_token) {
        const exp = new Date(Date.now() + (j.expires_in || 60 * 86400) * 1000).toISOString();
        db.prepare('UPDATE ig_accounts SET token = ?, token_exp = ?, refreshed_at = ? WHERE user_id = ?').run(j.access_token, exp, new Date().toISOString(), userId);
        return ig(j.access_token);
      }
    } catch (e) {
      console.error('[instagram] refresh', e.message);
    }
  }
  return ig(a.token);
}

const unixIso = (t) => {
  if (t == null) return new Date().toISOString();
  const n = Number(t);
  if (Number.isFinite(n)) return new Date(n < 1e12 ? n * 1000 : n).toISOString();
  const d = Date.parse(String(t).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isFinite(d) ? new Date(d).toISOString() : new Date().toISOString();
};

function describe(msg) {
  if (msg.text) return String(msg.text);
  const a = msg.attachments?.[0] || msg.attachment;
  if (a?.type) return { image: '[Photo]', video: '[Video]', audio: '[Voice message]', file: '[File]', share: '[Shared post]', story_mention: '[Mentioned you in their story]', ig_reel: '[Reel]', reel: '[Reel]' }[a.type] || `[${a.type}]`;
  if (msg.is_unsupported) return '[A message Instagram can’t show here]';
  return '';
}

function save(userId, { mid, peer, fromMe, text, at }) {
  if (!mid || !peer) return false;
  const r = db
    .prepare('INSERT OR IGNORE INTO ig_messages(user_id, mid, peer_id, from_me, text, at) VALUES(?, ?, ?, ?, ?, ?)')
    .run(userId, String(mid), String(peer), fromMe ? 1 : 0, String(text || '').slice(0, 4000), at);
  db.prepare('INSERT OR IGNORE INTO ig_peers(user_id, peer_id) VALUES(?, ?)').run(userId, String(peer));
  return r.changes > 0;
}

/** Fill in a person's @username from one of their messages (the webhook doesn't carry it). */
async function learnUsername(userId, peer, mid) {
  const p = db.prepare('SELECT username FROM ig_peers WHERE user_id = ? AND peer_id = ?').get(userId, peer);
  if (p?.username) return p.username;
  try {
    const m = await graph('GET', `/${encodeURIComponent(mid)}`, { fields: 'from,to' }, await tokenFor(userId));
    const who = m.from?.id === peer ? m.from : (m.to?.data || []).find((x) => x.id === peer);
    if (who?.username) {
      db.prepare('UPDATE ig_peers SET username = ? WHERE user_id = ? AND peer_id = ?').run(who.username, userId, peer);
      return who.username;
    }
  } catch (e) {
    console.error('[instagram] username', e.message);
  }
  return '';
}

/** The latest conversations (10, with their last 10 messages), right after connecting or on "Refresh". */
export async function importRecent(userId = uid()) {
  const a = igAccount(userId);
  if (!a) throw new Error('Connect Instagram first');
  const token = await tokenFor(userId);
  const convs = await graph('GET', `${self(token)}/conversations`, { platform: 'instagram', fields: 'id,updated_time', limit: '10' }, token);
  let added = 0;
  for (const c of (convs.data || []).slice(0, 10)) {
    const conv = await graph('GET', `/${encodeURIComponent(c.id)}`, { fields: 'messages.limit(10){id,created_time,from,to,message}' }, token);
    for (const m of conv.messages?.data || []) {
      const fromMe = String(m.from?.id) === String(a.ig_id);
      const other = fromMe ? m.to?.data?.[0] : m.from;
      if (!other?.id) continue;
      if (save(userId, { mid: m.id, peer: other.id, fromMe, text: m.message || '[Attachment]', at: unixIso(m.created_time) })) added++;
      if (other.username) db.prepare("UPDATE ig_peers SET username = ? WHERE user_id = ? AND peer_id = ? AND username = ''").run(other.username, userId, String(other.id));
    }
  }
  // what was already there counts as read
  db.prepare('UPDATE ig_peers SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(new Date().toISOString(), userId);
  return { added };
}

// ---------- the webhook ----------

/** Meta signs each delivery with the app secret: X-Hub-Signature-256: sha256=<hex of HMAC-SHA256(raw body)>. */
// (the Instagram app secret and the Meta App Secret can differ, so either one is accepted)
export function signatureOk(raw, header) {
  if (!header?.startsWith('sha256=')) return false;
  const got = Buffer.from(header.slice(7), 'hex');
  return [process.env.META_APP_SECRET, process.env.IG_APP_SECRET].filter(Boolean).some((secret) => {
    const want = crypto.createHmac('sha256', secret).update(raw).digest();
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  });
}

/** One webhook delivery: saved straight away; usernames and notifications follow in the background. Returns how many new messages were saved. */
export function receive(payload) {
  const roots = Array.isArray(payload) ? payload : [payload];
  const later = [];
  let n = 0;
  for (const root of roots) {
    if (root?.object !== 'instagram') continue;
    for (const entry of root.entry || []) {
      const accounts = db.prepare('SELECT * FROM ig_accounts WHERE ig_id = ?').all(String(entry.id));
      for (const a of accounts) {
        for (const ev of entry.messaging || []) {
          const msg = ev.message;
          if (!msg?.mid) continue;
          const fromMe = !!msg.is_echo || String(ev.sender?.id) === String(a.ig_id);
          const peer = String(fromMe ? ev.recipient?.id : ev.sender?.id);
          if (msg.is_deleted) {
            db.prepare('DELETE FROM ig_messages WHERE user_id = ? AND mid = ?').run(a.user_id, String(msg.mid));
            continue;
          }
          const text = describe(msg);
          if (!text) continue;
          if (!save(a.user_id, { mid: msg.mid, peer, fromMe, text, at: unixIso(ev.timestamp) })) continue;
          n++;
          if (fromMe) {
            // sent from the Instagram app itself: the conversation is read up to here
            db.prepare('UPDATE ig_peers SET read_at = ? WHERE user_id = ? AND peer_id = ?').run(new Date().toISOString(), a.user_id, peer);
            continue;
          }
          // after answering Meta: who it is, then a notification
          later.push(async () => {
            const name = await learnUsername(a.user_id, peer, msg.mid);
            await asUser(a.user_id, () =>
              pushAll({ title: name ? `@${name} on Instagram` : 'New Instagram message', body: text.slice(0, 140), url: `/inbox?with=${encodeURIComponent(peer)}`, tag: `ig-${peer}` })
            );
          });
        }
      }
    }
  }
  if (later.length)
    setTimeout(async () => {
      for (const job of later) await job().catch((e) => console.error('[instagram] after webhook', e.message));
    }, 0);
  return n;
}

// ---------- reading and sending ----------

const handleOf = (u) => (u ? `@${u}` : '');

/** The lead (in the current offer) whose contact is this @handle, if any. */
function leadFor(offerId, username) {
  if (!username || !offerId) return null;
  // only contacts written as an @handle: a plain name like "Dave" is not the Instagram user dave
  return db.prepare(`SELECT id FROM leads WHERE offer_id = ? AND ${ownOffers()} AND lower(trim(contact)) = ? ORDER BY id DESC LIMIT 1`).get(offerId, '@' + username.toLowerCase())?.id ?? null;
}

function windowFor(lastIn) {
  if (!lastIn) return { open: false, until: null, agent: false };
  const t = Date.parse(lastIn);
  const now = Date.now();
  if (now < t + WINDOW_MS) return { open: true, until: new Date(t + WINDOW_MS).toISOString(), agent: false };
  if (humanAgent() && now < t + AGENT_MS) return { open: true, until: new Date(t + AGENT_MS).toISOString(), agent: true };
  return { open: false, until: null, agent: false };
}

/** Conversations, newest first, with the last message, unread state, reply window and matching lead. */
export function threads(offerId) {
  const userId = uid();
  const rows = db
    .prepare(
      `SELECT p.peer_id, p.username, p.read_at,
         (SELECT max(at) FROM ig_messages m WHERE m.user_id = p.user_id AND m.peer_id = p.peer_id) AS last_at,
         (SELECT max(at) FROM ig_messages m WHERE m.user_id = p.user_id AND m.peer_id = p.peer_id AND m.from_me = 0) AS last_in
       FROM ig_peers p WHERE p.user_id = ? ORDER BY last_at DESC LIMIT 200`
    )
    .all(userId);
  const last = db.prepare('SELECT text, from_me FROM ig_messages WHERE user_id = ? AND peer_id = ? ORDER BY at DESC, rowid DESC LIMIT 1');
  return rows
    .filter((r) => r.last_at)
    .map((r) => {
      const l = last.get(userId, r.peer_id);
      return {
        peer: r.peer_id,
        username: r.username,
        handle: handleOf(r.username),
        lastAt: r.last_at,
        lastText: l?.text || '',
        lastFromMe: !!l?.from_me,
        unread: !!r.last_in && (!r.read_at || r.read_at < r.last_in),
        window: windowFor(r.last_in),
        leadId: leadFor(offerId, r.username)
      };
    });
}

export function unreadCount() {
  const u = currentUser();
  if (u == null || !igAccount(u)) return 0;
  return db
    .prepare(
      `SELECT count(*) n FROM ig_peers p WHERE p.user_id = ? AND EXISTS (SELECT 1 FROM ig_messages m WHERE m.user_id = p.user_id AND m.peer_id = p.peer_id
         AND m.from_me = 0 AND (p.read_at IS NULL OR m.at > p.read_at))`
    )
    .get(u).n;
}

/** One conversation (oldest first). Opening it marks it read. */
export function thread(peer, offerId, { markRead = true } = {}) {
  const userId = uid();
  const p = db.prepare('SELECT * FROM ig_peers WHERE user_id = ? AND peer_id = ?').get(userId, String(peer));
  if (!p) return null;
  const messages = db
    .prepare('SELECT mid, from_me, text, at FROM ig_messages WHERE user_id = ? AND peer_id = ? ORDER BY at, rowid')
    .all(userId, p.peer_id)
    .slice(-300)
    .map((m) => ({ id: m.mid, fromMe: !!m.from_me, text: m.text, at: m.at }));
  if (markRead) db.prepare('UPDATE ig_peers SET read_at = ? WHERE user_id = ? AND peer_id = ?').run(new Date().toISOString(), userId, p.peer_id);
  const lastIn = [...messages].reverse().find((m) => !m.fromMe)?.at || null;
  return { peer: p.peer_id, username: p.username, handle: handleOf(p.username), messages, window: windowFor(lastIn), leadId: leadFor(offerId, p.username) };
}

/** The conversation with a lead, found by its @handle. */
export function threadForHandle(handle, offerId) {
  const raw = String(handle || '').trim();
  if (!raw.startsWith('@')) return null;
  const h = raw.slice(1).toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(h)) return null;
  const p = db.prepare('SELECT peer_id FROM ig_peers WHERE user_id = ? AND lower(username) = ?').get(uid(), h);
  return p ? thread(p.peer_id, offerId, { markRead: false }) : null;
}

/** Send a reply. Inside 24 hours it's a normal message; up to 7 days it goes with the human agent tag. */
export async function send(peer, text) {
  const userId = uid();
  const t = String(text || '').trim();
  if (!t) throw new Error('Write a message first');
  if (Buffer.byteLength(t, 'utf8') > 1000) throw new Error('Instagram messages can be up to 1,000 characters');
  const th = thread(peer, null, { markRead: false });
  if (!th) throw new Error('Conversation not found');
  if (!th.window.open) throw new Error(`Instagram only lets you reply within ${humanAgent() ? '7 days' : '24 hours'} of their last message. They need to message you again first.`);
  const body = { recipient: { id: th.peer }, message: { text: t } };
  if (th.window.agent) Object.assign(body, { messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' });
  const auth = await tokenFor(userId);
  const r = await graph('POST', `${self(auth)}/messages`, {}, auth, body);
  const mid = r.message_id || `local-${crypto.randomUUID()}`;
  const at = new Date().toISOString();
  // the webhook echoes it back too; the shared message id keeps it to one copy
  save(userId, { mid, peer: th.peer, fromMe: true, text: t, at });
  db.prepare('UPDATE ig_peers SET read_at = ? WHERE user_id = ? AND peer_id = ?').run(at, userId, th.peer);
  return { id: mid, fromMe: true, text: t, at };
}
