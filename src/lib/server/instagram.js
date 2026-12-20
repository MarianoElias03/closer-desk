import crypto from 'node:crypto';
import { db, asUser, currentUser, ownOffers, createLead, getSettings, getOffer } from './db.js';
import { dayKey } from '../time.js';
import { fillMerge, leadValues } from '../merge.js';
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
// Several Instagram accounts per login, each on one offer (offer_id), or on every offer that has none of
// its own (offer_id NULL). The first version kept one per login: moved over once, keeping it.
if (!db.prepare("SELECT 1 FROM pragma_table_info('ig_accounts') WHERE name = 'offer_id'").get()) {
  db.transaction(() => {
    db.exec(`
      CREATE TABLE ig_accounts_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        ig_id TEXT NOT NULL UNIQUE,
        username TEXT NOT NULL DEFAULT '',
        token TEXT NOT NULL,
        token_exp TEXT,
        refreshed_at TEXT,
        connected_at TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'ig',
        offer_id INTEGER
      );
      INSERT OR IGNORE INTO ig_accounts_new(user_id, ig_id, username, token, token_exp, refreshed_at, connected_at, mode)
        SELECT user_id, ig_id, username, token, token_exp, refreshed_at, connected_at, mode FROM ig_accounts;
      DROP TABLE ig_accounts;
      ALTER TABLE ig_accounts_new RENAME TO ig_accounts;
      CREATE INDEX IF NOT EXISTS ig_accounts_user ON ig_accounts(user_id);
    `);
  })();
}
// what kinds of things were attached to a message (["image", "share"]): only the kinds, never the
// photo, video or its link. Those load live from Instagram when the chat is opened (liveMedia).
if (!db.prepare("SELECT 1 FROM pragma_table_info('ig_messages') WHERE name = 'media'").get()) db.exec("ALTER TABLE ig_messages ADD COLUMN media TEXT NOT NULL DEFAULT '[]'");
// links kept by the first version: keep only the kinds
for (const r of db.prepare("SELECT rowid, media FROM ig_messages WHERE media LIKE '%\"url\"%'").all()) {
  let kinds = [];
  try {
    kinds = JSON.parse(r.media).map((m) => m?.type || 'file');
  } catch {}
  db.prepare('UPDATE ig_messages SET media = ? WHERE rowid = ?').run(JSON.stringify(kinds), r.rowid);
}
// "Not a lead": no automations, follow-ups or auto-adding as a lead for this person
if (!db.prepare("SELECT 1 FROM pragma_table_info('ig_peers') WHERE name = 'not_lead'").get()) db.exec('ALTER TABLE ig_peers ADD COLUMN not_lead INTEGER NOT NULL DEFAULT 0');
// which account a conversation is on
if (!db.prepare("SELECT 1 FROM pragma_table_info('ig_peers') WHERE name = 'ig_id'").get()) {
  db.exec('ALTER TABLE ig_peers ADD COLUMN ig_id TEXT');
  db.exec('UPDATE ig_peers SET ig_id = (SELECT a.ig_id FROM ig_accounts a WHERE a.user_id = ig_peers.user_id ORDER BY a.id LIMIT 1)');
}

export const igConfigured = () => unified() || !!(process.env.IG_APP_ID && process.env.IG_APP_SECRET);
const uid = () => {
  const u = currentUser();
  if (u == null) throw new Error('Not signed in');
  return u;
};
/** Every Instagram account on this login. */
export const igAccounts = (userId = currentUser()) => (userId == null ? [] : db.prepare('SELECT * FROM ig_accounts WHERE user_id = ? ORDER BY id').all(userId));
/** The account an offer uses: its own, else the one for "other offers". */
export function igAccountFor(offerId, userId = currentUser()) {
  if (userId == null) return null;
  return (
    (offerId != null && db.prepare('SELECT * FROM ig_accounts WHERE user_id = ? AND offer_id = ? ORDER BY id LIMIT 1').get(userId, Number(offerId))) ||
    db.prepare('SELECT * FROM ig_accounts WHERE user_id = ? AND offer_id IS NULL ORDER BY id LIMIT 1').get(userId) ||
    null
  );
}
/** Any account on this login (for "is Instagram connected at all"). */
export const igAccount = (userId = currentUser()) => igAccounts(userId)[0] || null;
const byIg = (igId) => db.prepare('SELECT * FROM ig_accounts WHERE ig_id = ?').get(String(igId || '')) || null;

/** What the Inbox and Settings show about the connection for an offer (never a token). */
export function igStatus(offerId) {
  const a = igAccountFor(offerId);
  return {
    configured: igConfigured(),
    replyDays: humanAgent() ? 7 : 1,
    connected: !!a,
    username: a?.username || '',
    igId: a?.ig_id || null,
    connectedAt: a?.connected_at || null,
    // this offer is borrowing the account shared by offers without their own
    shared: !!a && a.offer_id == null,
    accounts: igAccounts().map((x) => ({ igId: x.ig_id, username: x.username, offerId: x.offer_id, mode: x.mode }))
  };
}

/** Which offer an account is on (null: every offer without its own). An offer keeps one account. */
export function assignAccount(igId, offerId) {
  const userId = uid();
  const a = byIg(igId);
  if (!a || a.user_id !== userId) throw new Error('Account not found');
  const o = offerId == null || offerId === '' ? null : Number(offerId);
  if (o != null && !getOffer(o)) throw new Error('That offer is gone');
  db.transaction(() => {
    if (o != null) db.prepare('UPDATE ig_accounts SET offer_id = NULL WHERE user_id = ? AND offer_id = ? AND ig_id != ?').run(userId, o, a.ig_id);
    db.prepare('UPDATE ig_accounts SET offer_id = ? WHERE id = ?').run(o, a.id);
  })();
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
    // the account hasn't let apps into its DMs (off by default): say where to switch it on
    if (/disabled access to Instagram Direct Messaging|Outside of Instagram App/i.test(msg))
      throw new Error('Instagram is blocking Closer Desk from your DMs. In the Instagram app: Settings and activity > Messages and story replies > Message controls > Connected tools > switch on "Allow access to messages". Then press refresh here.');
    throw new Error(`Instagram ${what}: ${msg}`);
  }
  return j;
}

function saveAccount({ igId, username, token, exp, mode, offerId }) {
  const now = new Date().toISOString();
  const userId = uid();
  const had = byIg(igId);
  // one Instagram account belongs to one Closer Desk login at a time
  if (had && had.user_id !== userId) {
    db.prepare('DELETE FROM ig_peers WHERE user_id = ? AND ig_id = ?').run(had.user_id, igId);
    db.prepare('DELETE FROM ig_accounts WHERE id = ?').run(had.id);
  }
  db.prepare(
    `INSERT INTO ig_accounts(user_id, ig_id, username, token, token_exp, refreshed_at, connected_at, mode) VALUES(?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(ig_id) DO UPDATE SET user_id = excluded.user_id, username = excluded.username, token = excluded.token,
       token_exp = excluded.token_exp, refreshed_at = excluded.refreshed_at, connected_at = excluded.connected_at, mode = excluded.mode`
  ).run(userId, igId, username || '', token, exp, now, now, mode);
  // a new account goes on the offer it was connected from (an account already here keeps its offer);
  // the very first one serves every offer
  if (!had || had.user_id !== userId) {
    const first = igAccounts(userId).length === 1;
    if (!first && offerId != null) assignAccount(igId, offerId);
  }
  // bring in recent conversations in the background
  importRecent(byIg(igId)).catch((e) => console.error('[instagram] import', e.message));
  return { username: username || '' };
}

/** Unified login: code -> business system-user token (doesn't expire) -> the Instagram account it was given. */
async function finishUnified(code, redirectUri, offerId) {
  const q = new URLSearchParams({ client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET, redirect_uri: redirectUri, code: String(code) });
  const t = await readJson(await fetch(`${FB_GRAPH}/${VERSION}/oauth/access_token?${q}`, { signal: AbortSignal.timeout(20000) }), 'sign-in');
  if (!t.access_token) throw new Error('Instagram sign-in: no token came back');
  const auth = { token: t.access_token, mode: 'fb', igId: null };
  const accts = await graph('GET', '/me/assigned_instagram_accounts', { fields: 'id,username' }, auth);
  const list = (accts.data || []).filter((m) => m?.id);
  if (!list.length) throw new Error('Instagram: no Instagram account was shared. Connect again and pick your Instagram business account.');
  // the one picked this time: one not connected yet, else the first
  const m = list.find((x) => !byIg(x.id)) || list[0];
  auth.igId = String(m.id);
  // messages for this account come to our webhook (also switchable in the App Dashboard)
  await graph('POST', `/${auth.igId}/subscribed_apps`, { subscribed_fields: 'messages' }, auth).catch((e) => console.error('[instagram] subscribe', e.message));
  return saveAccount({ igId: auth.igId, username: m.username, token: t.access_token, exp: t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null, mode: 'fb', offerId });
}

/** The redirect back from Instagram: code -> short-lived token -> long-lived token -> account -> webhooks on. */
export async function finishConnect(code, redirectUri, offerId = null) {
  if (unified()) return finishUnified(code, redirectUri, offerId);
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
  return saveAccount({ igId: String(m.user_id), username: m.username, token, exp, mode: 'ig', offerId });
}

/** Disconnect one account: its token, its conversations and its automations go. */
export function disconnect(igId) {
  const userId = uid();
  const a = byIg(igId);
  if (!a || a.user_id !== userId) return;
  db.transaction(() => {
    db.prepare('DELETE FROM ig_messages WHERE user_id = ? AND peer_id IN (SELECT peer_id FROM ig_peers WHERE user_id = ? AND ig_id = ?)').run(userId, userId, a.ig_id);
    db.prepare('DELETE FROM ig_peers WHERE user_id = ? AND ig_id = ?').run(userId, a.ig_id);
    db.prepare('DELETE FROM ig_rule_runs WHERE rule_id IN (SELECT id FROM ig_rules WHERE user_id = ? AND ig_id = ?)').run(userId, a.ig_id);
    db.prepare('DELETE FROM ig_rules WHERE user_id = ? AND ig_id = ?').run(userId, a.ig_id);
    db.prepare('DELETE FROM ig_accounts WHERE id = ?').run(a.id);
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

/** How to call Instagram as an account (a row). Instagram-login tokens last 60 days, so they're refreshed after a week. */
async function tokenFor(a) {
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
        db.prepare('UPDATE ig_accounts SET token = ?, token_exp = ?, refreshed_at = ? WHERE id = ?').run(j.access_token, exp, new Date().toISOString(), a.id);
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

const MEDIA_WORD = { image: 'Photo', video: 'Video', audio: 'Voice message', file: 'File', share: 'Shared post', story_mention: 'Mentioned you in their story', story_reply: 'Replied to your story', ig_reel: 'Reel', reel: 'Reel', link: 'Link', animated_image: 'GIF', sticker: 'Sticker' };
const mediaWord = (t) => MEDIA_WORD[t] || 'Attachment';

/** What's attached to a webhook message, with its link: [{ type, url, preview, title }]. */
function mediaOf(msg) {
  const list = [...(msg.attachments || []), ...(msg.attachment ? [msg.attachment] : [])].map((a) => ({
    type: a.type || 'file',
    url: a.payload?.url || a.payload?.link || null,
    preview: a.payload?.preview_url || null,
    title: a.payload?.title || ''
  }));
  // a reply to your story links the story
  if (msg.reply_to?.story?.url) list.push({ type: 'story_reply', url: msg.reply_to.story.url, preview: null, title: '' });
  return list.filter((m) => m.url || m.type);
}

/** The message as text for lists and notifications: its words, else what was sent ("[Photo]"). */
function describe(msg, media = mediaOf(msg)) {
  if (msg.text) return String(msg.text);
  if (media.length) return `[${mediaWord(media[0].type)}${media.length > 1 ? ` +${media.length - 1}` : ''}]`;
  if (msg.is_unsupported) return '[A message Instagram can’t show here]';
  return '';
}

/** Attachments from the Conversations API (a message read back with fields attachments, shares, story). */
function mediaFromApi(m) {
  const out = [];
  for (const a of m.attachments?.data || []) {
    if (a.image_data) out.push({ type: a.image_data.animated_gif_url ? 'animated_image' : 'image', url: a.image_data.url || a.image_data.animated_gif_url, preview: a.image_data.preview_url || null, title: '' });
    else if (a.video_data) out.push({ type: 'video', url: a.video_data.url, preview: a.video_data.preview_url || null, title: '' });
    else if (a.file_url) out.push({ type: /audio/.test(a.mime_type || '') ? 'audio' : 'file', url: a.file_url, preview: null, title: a.name || '' });
  }
  for (const sh of m.shares?.data || []) out.push({ type: 'share', url: sh.link || null, preview: null, title: sh.name || sh.description || '' });
  if (m.story?.mention?.link) out.push({ type: 'story_mention', url: m.story.mention.link, preview: null, title: '' });
  if (m.story?.reply_to?.link) out.push({ type: 'story_reply', url: m.story.reply_to.link, preview: null, title: '' });
  return out;
}

function save(a, { mid, peer, fromMe, text, at, media = [] }) {
  if (!mid || !peer) return false;
  const r = db
    .prepare('INSERT OR IGNORE INTO ig_messages(user_id, mid, peer_id, from_me, text, at, media) VALUES(?, ?, ?, ?, ?, ?, ?)')
    .run(a.user_id, String(mid), String(peer), fromMe ? 1 : 0, String(text || '').slice(0, 4000), at, JSON.stringify(media.map((m) => m.type || 'file')).slice(0, 500));
  db.prepare('INSERT OR IGNORE INTO ig_peers(user_id, peer_id, ig_id) VALUES(?, ?, ?)').run(a.user_id, String(peer), a.ig_id);
  return r.changes > 0;
}

/** Fill in a person's @username from one of their messages (the webhook doesn't carry it). */
async function learnUsername(a, peer, mid) {
  const userId = a.user_id;
  const p = db.prepare('SELECT username FROM ig_peers WHERE user_id = ? AND peer_id = ?').get(userId, peer);
  if (p?.username) return p.username;
  try {
    const m = await graph('GET', `/${encodeURIComponent(mid)}`, { fields: 'from,to' }, await tokenFor(a));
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
export async function importRecent(a) {
  if (!a) throw new Error('Connect Instagram first');
  const userId = a.user_id;
  const token = await tokenFor(a);
  const convs = await graph('GET', `${self(token)}/conversations`, { platform: 'instagram', fields: 'id,updated_time', limit: '10' }, token);
  let added = 0;
  for (const c of (convs.data || []).slice(0, 10)) {
    const conv = await graph('GET', `/${encodeURIComponent(c.id)}`, { fields: 'messages.limit(10){id,created_time,from,to,message,attachments,shares,story}' }, token);
    for (const m of conv.messages?.data || []) {
      const fromMe = String(m.from?.id) === String(a.ig_id);
      const other = fromMe ? m.to?.data?.[0] : m.from;
      if (!other?.id) continue;
      const media = mediaFromApi(m);
      const text = m.message || (media.length ? `[${mediaWord(media[0].type)}${media.length > 1 ? ` +${media.length - 1}` : ''}]` : '[Attachment]');
      if (save(a, { mid: m.id, peer: other.id, fromMe, text, at: unixIso(m.created_time), media })) added++;
      // already here without the kinds of its attachments: note them (never the links)
      else if (media.length) db.prepare("UPDATE ig_messages SET media = ? WHERE user_id = ? AND mid = ? AND media = '[]'").run(JSON.stringify(media.map((x) => x.type)), userId, String(m.id));
      if (other.username) db.prepare("UPDATE ig_peers SET username = ? WHERE user_id = ? AND peer_id = ? AND username = ''").run(other.username, userId, String(other.id));
    }
  }
  // what was already there counts as read
  db.prepare('UPDATE ig_peers SET read_at = ? WHERE user_id = ? AND ig_id = ? AND read_at IS NULL').run(new Date().toISOString(), userId, a.ig_id);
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
          const media = mediaOf(msg);
          const text = describe(msg, media);
          if (!text) continue;
          if (!save(a, { mid: msg.mid, peer, fromMe, text, at: unixIso(ev.timestamp), media })) continue;
          n++;
          if (fromMe) {
            // sent from the Instagram app itself: the conversation is read up to here
            db.prepare('UPDATE ig_peers SET read_at = ? WHERE user_id = ? AND peer_id = ?').run(new Date().toISOString(), a.user_id, peer);
            continue;
          }
          // after answering Meta: who it is, then a notification
          const first = db.prepare('SELECT count(*) n FROM ig_messages WHERE user_id = ? AND peer_id = ?').get(a.user_id, peer).n === 1;
          later.push(async () => {
            const name = await learnUsername(a, peer, msg.mid);
            await asUser(a.user_id, () =>
              pushAll({ title: name ? `@${name} on Instagram` : 'New Instagram message', body: text.slice(0, 140), url: `/inbox?with=${encodeURIComponent(peer)}`, tag: `ig-${peer}` })
            );
            await asUser(a.user_id, () => onMessage(a, { peer, mid: String(msg.mid), text, first, username: name }));
          });
        }
        // comments on your posts (the "comments" webhook field): comment-to-DM automations
        for (const ch of entry.changes || []) {
          const v = ch.value || {};
          if (ch.field !== 'comments' || !v.id || String(v.from?.id) === String(a.ig_id)) continue;
          later.push(() => asUser(a.user_id, () => onComment(a, { id: String(v.id), text: String(v.text || ''), from: v.from || {}, media: v.media?.id ? String(v.media.id) : null })));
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
  const acct = igAccountFor(offerId);
  if (!acct) return [];
  const rows = db
    .prepare(
      `SELECT p.peer_id, p.username, p.read_at, p.not_lead,
         (SELECT max(at) FROM ig_messages m WHERE m.user_id = p.user_id AND m.peer_id = p.peer_id) AS last_at,
         (SELECT max(at) FROM ig_messages m WHERE m.user_id = p.user_id AND m.peer_id = p.peer_id AND m.from_me = 0) AS last_in
       FROM ig_peers p WHERE p.user_id = ? AND p.ig_id = ? ORDER BY last_at DESC LIMIT 200`
    )
    .all(userId, acct.ig_id);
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
        leadId: leadFor(offerId, r.username),
        notLead: !!r.not_lead
      };
    });
}

export function unreadCount(offerId) {
  const u = currentUser();
  const acct = u == null ? null : igAccountFor(offerId, u);
  if (!acct) return 0;
  return db
    .prepare(
      `SELECT count(*) n FROM ig_peers p WHERE p.user_id = ? AND p.ig_id = ? AND EXISTS (SELECT 1 FROM ig_messages m WHERE m.user_id = p.user_id AND m.peer_id = p.peer_id
         AND m.from_me = 0 AND (p.read_at IS NULL OR m.at > p.read_at))`
    )
    .get(u, acct.ig_id).n;
}

/** One conversation (oldest first). Opening it marks it read. */
export function thread(peer, offerId, { markRead = true } = {}) {
  const userId = uid();
  const p = db.prepare('SELECT * FROM ig_peers WHERE user_id = ? AND peer_id = ?').get(userId, String(peer));
  if (!p) return null;
  const messages = db
    .prepare('SELECT mid, from_me, text, at, media FROM ig_messages WHERE user_id = ? AND peer_id = ? ORDER BY at, rowid')
    .all(userId, p.peer_id)
    .slice(-300)
    .map((m) => {
      let kinds = [];
      try {
        kinds = JSON.parse(m.media || '[]').filter((k) => typeof k === 'string');
      } catch {}
      // brought in before attachments were noted ("[Attachment]", or nothing at all): still an attachment
      if (!kinds.length && (m.text === '' || m.text === '[Attachment]')) kinds = ['attachment'];
      // "[Photo]" is only a stand-in for lists: in the chat the photo itself loads in its place
      const placeholder = kinds.length && (m.text === '' || /^\[[^\]]+\]$/.test(m.text));
      return { id: m.mid, fromMe: !!m.from_me, text: placeholder ? '' : m.text, at: m.at, kinds: kinds.map((k) => ({ type: k, label: mediaWord(k) })) };
    });
  if (markRead) db.prepare('UPDATE ig_peers SET read_at = ? WHERE user_id = ? AND peer_id = ?').run(new Date().toISOString(), userId, p.peer_id);
  const lastIn = [...messages].reverse().find((m) => !m.fromMe)?.at || null;
  return { peer: p.peer_id, username: p.username, handle: handleOf(p.username), messages, window: windowFor(lastIn), leadId: leadFor(offerId, p.username), notLead: !!p.not_lead };
}

// attachments fetched from Instagram for an open chat: kept in memory for a few minutes, never saved
const liveCache = new Map(); // mid -> { at, media }
const LIVE_MS = 10 * 60e3;

/**
 * The photos, videos and links in a conversation's messages, straight from Instagram (they aren't
 * stored). Instagram lets apps read the 20 most recent messages of a chat; older ones show as a label.
 * Returns { [messageId]: [{ type, url, preview, title, label }] }.
 */
export async function liveMedia(peer) {
  const userId = uid();
  const p = db.prepare('SELECT ig_id FROM ig_peers WHERE user_id = ? AND peer_id = ?').get(userId, String(peer));
  const a = p?.ig_id ? byIg(p.ig_id) : null;
  if (!a) return {};
  // ones known to have an attachment, and older ones that only say "[Attachment]" (or nothing)
  const rows = db
    .prepare("SELECT mid FROM ig_messages WHERE user_id = ? AND peer_id = ? AND (media != '[]' OR text IN ('', '[Attachment]')) ORDER BY at DESC LIMIT 20")
    .all(userId, String(peer));
  const out = {};
  const auth = await tokenFor(a);
  for (const r of rows) {
    const hit = liveCache.get(r.mid);
    if (hit && Date.now() - hit.at < LIVE_MS) {
      out[r.mid] = hit.media;
      continue;
    }
    try {
      const m = await graph('GET', `/${encodeURIComponent(r.mid)}`, { fields: 'attachments,shares,story' }, auth);
      const media = mediaFromApi(m)
        .filter((x) => /^https:\/\//.test(x.url || ''))
        .map((x) => ({ ...x, label: mediaWord(x.type) }));
      liveCache.set(r.mid, { at: Date.now(), media });
      out[r.mid] = media;
      // note what kind it was, so lists say "[Photo]" rather than "[Attachment]" (never the link)
      if (media.length)
        db.prepare("UPDATE ig_messages SET media = ?, text = CASE WHEN text IN ('', '[Attachment]') THEN ? ELSE text END WHERE user_id = ? AND mid = ?").run(
          JSON.stringify(media.map((x) => x.type)), `[${media[0].label}]`, userId, r.mid
        );
    } catch (e) {
      out[r.mid] = [];
    }
  }
  if (liveCache.size > 2000) for (const [k, v] of liveCache) if (Date.now() - v.at > LIVE_MS) liveCache.delete(k);
  return out;
}

/** Mark a conversation "Not a lead" (or undo it): automations, follow-ups and auto-adding leave them alone. */
export function setNotLead(peer, on) {
  const userId = uid();
  const n = db.prepare('UPDATE ig_peers SET not_lead = ? WHERE user_id = ? AND peer_id = ?').run(on ? 1 : 0, userId, String(peer)).changes;
  if (!n) throw new Error('Conversation not found');
  return !!on;
}
/** Is this person marked "Not a lead" on this account (by Instagram id or @handle)? */
function isNotLead(a, peer, username) {
  return !!db
    .prepare('SELECT 1 FROM ig_peers WHERE user_id = ? AND ig_id = ? AND not_lead = 1 AND (peer_id = ? OR (? != \'\' AND lower(username) = ?))')
    .get(a.user_id, a.ig_id, String(peer || ''), String(username || ''), String(username || '').toLowerCase());
}

/** The conversation with a lead, found by its @handle. */
export function threadForHandle(handle, offerId) {
  const raw = String(handle || '').trim();
  if (!raw.startsWith('@')) return null;
  const h = raw.slice(1).toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(h)) return null;
  const acct = igAccountFor(offerId);
  if (!acct) return null;
  const p = db.prepare('SELECT peer_id FROM ig_peers WHERE user_id = ? AND ig_id = ? AND lower(username) = ?').get(uid(), acct.ig_id, h);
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
  const peerRow = db.prepare('SELECT ig_id FROM ig_peers WHERE user_id = ? AND peer_id = ?').get(userId, th.peer);
  const acct = (peerRow?.ig_id && byIg(peerRow.ig_id)) || igAccount(userId);
  const auth = await tokenFor(acct);
  const r = await graph('POST', `${self(auth)}/messages`, {}, auth, body);
  const mid = r.message_id || `local-${crypto.randomUUID()}`;
  const at = new Date().toISOString();
  // the webhook echoes it back too; the shared message id keeps it to one copy
  save(acct, { mid, peer: th.peer, fromMe: true, text: t, at });
  db.prepare('UPDATE ig_peers SET read_at = ? WHERE user_id = ? AND peer_id = ?').run(at, userId, th.peer);
  return { id: mid, fromMe: true, text: t, at };
}

/** A Graph API call with this account's Unified-login token (graph.facebook.com), for Meta ads and the like. */
export async function metaApi(offerId, method, path, params = {}, body) {
  const a = igAccountFor(offerId, uid());
  if (!a || a.mode !== 'fb') throw new Error('Connect Instagram (Unified login) first');
  return graph(method, path, params, await tokenFor(a), body);
}

// ---------- automations ----------
// Instagram only allows replies, so these react to what people do: a welcome for a first message,
// set replies for keywords, a DM to people who comment a keyword on your posts, and one follow-up
// while the 24-hour window is still open. Each can also add the person as a lead.

db.exec(`
CREATE TABLE IF NOT EXISTS ig_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  keywords TEXT NOT NULL DEFAULT '',
  reply TEXT NOT NULL DEFAULT '',
  wait_minutes INTEGER NOT NULL DEFAULT 0,
  lead_offer INTEGER,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ig_rule_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  rule_id INTEGER NOT NULL,
  peer TEXT NOT NULL DEFAULT '',
  ref TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL,
  UNIQUE (rule_id, ref)
);
CREATE INDEX IF NOT EXISTS ig_rule_runs_peer ON ig_rule_runs(rule_id, peer, at);
`);
// which Instagram account a rule runs on
if (!db.prepare("SELECT 1 FROM pragma_table_info('ig_rules') WHERE name = 'ig_id'").get()) {
  db.exec('ALTER TABLE ig_rules ADD COLUMN ig_id TEXT');
  db.exec('UPDATE ig_rules SET ig_id = (SELECT a.ig_id FROM ig_accounts a WHERE a.user_id = ig_rules.user_id ORDER BY a.id LIMIT 1)');
}

export const RULE_KINDS = [
  { key: 'welcome', label: 'Welcome a first message', help: 'Someone DMs you for the first time' },
  { key: 'keyword', label: 'Reply to keywords', help: 'A DM contains one of the words' },
  { key: 'comment', label: 'DM people who comment', help: 'Someone comments one of the words on your posts (any comment if blank)' },
  { key: 'followup', label: 'Follow up before the window closes', help: 'They messaged, you haven’t replied, and this long has passed (under 24 hours)' }
];

const shapeRule = (r) => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  keywords: r.keywords,
  reply: r.reply,
  waitMinutes: r.wait_minutes,
  leadOffer: r.lead_offer,
  enabled: !!r.enabled,
  runs: db.prepare('SELECT peer, status, reason, at FROM ig_rule_runs WHERE rule_id = ? ORDER BY id DESC LIMIT 5').all(r.id),
  sent: db.prepare("SELECT count(*) n FROM ig_rule_runs WHERE rule_id = ? AND status = 'sent'").get(r.id).n
});
export function listRules(offerId) {
  const a = igAccountFor(offerId, uid());
  return a ? db.prepare('SELECT * FROM ig_rules WHERE user_id = ? AND ig_id = ? ORDER BY id').all(a.user_id, a.ig_id).map(shapeRule) : [];
}

export async function saveRule(o, offerId) {
  const userId = uid();
  const acct = igAccountFor(offerId, userId);
  if (!acct) throw new Error('Connect an Instagram account for this offer first');
  const kind = RULE_KINDS.some((k) => k.key === o.kind) ? o.kind : null;
  if (!kind) throw new Error('Pick what starts it');
  const reply = String(o.reply || '').trim().slice(0, 1000);
  if (!reply) throw new Error('Write the reply');
  const keywords = String(o.keywords || '').split(',').map((k) => k.trim()).filter(Boolean).join(', ').slice(0, 300);
  if (kind === 'keyword' && !keywords) throw new Error('Add at least one keyword');
  const wait = kind === 'followup' ? Math.min(23 * 60, Math.max(15, Math.round(Number(o.waitMinutes) || 0))) : 0;
  const leadOffer = o.leadOffer == null || o.leadOffer === '' ? null : Number(o.leadOffer);
  if (leadOffer != null && !getOffer(leadOffer)) throw new Error('That offer is gone');
  const f = [kind, String(o.name || '').trim().slice(0, 80), keywords, reply, wait, leadOffer, o.enabled === false ? 0 : 1];
  let id = Number(o.id) || null;
  if (id && db.prepare('SELECT 1 FROM ig_rules WHERE id = ? AND user_id = ?').get(id, userId))
    db.prepare('UPDATE ig_rules SET kind = ?, name = ?, keywords = ?, reply = ?, wait_minutes = ?, lead_offer = ?, enabled = ? WHERE id = ?').run(...f, id);
  else id = Number(db.prepare('INSERT INTO ig_rules(kind, name, keywords, reply, wait_minutes, lead_offer, enabled, user_id, created_at, ig_id) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(...f, userId, new Date().toISOString(), acct.ig_id).lastInsertRowid);
  // comment rules need comment notifications from Meta for this account
  if (kind === 'comment') {
    const auth = await tokenFor(acct);
    await graph('POST', `${self(auth)}/subscribed_apps`, { subscribed_fields: 'messages,comments' }, auth).catch((e) => console.error('[instagram] subscribe comments', e.message));
  }
  return shapeRule(db.prepare('SELECT * FROM ig_rules WHERE id = ?').get(id));
}
export const deleteRule = (id) => db.prepare('DELETE FROM ig_rules WHERE id = ? AND user_id = ?').run(Number(id), uid()).changes;

const rulesOf = (a, kind) => db.prepare('SELECT * FROM ig_rules WHERE user_id = ? AND ig_id = ? AND kind = ? AND enabled = 1 ORDER BY id').all(a.user_id, a.ig_id, kind);
const words = (r) => r.keywords.split(',').map((k) => k.trim().toLowerCase()).filter(Boolean);
const matches = (r, text) => {
  const w = words(r);
  const t = String(text || '').toLowerCase();
  return !w.length || w.some((k) => new RegExp(`(^|[^\\p{L}\\p{N}])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u').test(t));
};
// the reply with the person's details: their @handle, and the name and business from their lead (when
// that @handle is a lead on one of your offers), with fallbacks for what's missing
function fill(r, username) {
  const lead = username ? db.prepare(`SELECT contact, business, email, phone, suburb FROM leads WHERE lower(contact) = ? AND ${ownOffers()} ORDER BY updated_at DESC LIMIT 1`).get(`@${String(username).toLowerCase()}`) : null;
  const offer = r.lead_offer ? getOffer(r.lead_offer)?.name || '' : '';
  return fillMerge(r.reply, { ...leadValues({ ...(lead || {}), username }), offer, myName: '' });
}
function logRun(r, peer, ref, status, reason = '') {
  return db.prepare('INSERT OR IGNORE INTO ig_rule_runs(user_id, rule_id, peer, ref, status, reason, at) VALUES(?, ?, ?, ?, ?, ?, ?)').run(r.user_id, r.id, peer, ref, status, reason, new Date().toISOString()).changes > 0;
}

/** The person as a lead on the rule's offer (by @handle), if they aren't one yet. */
function addLead(r, username) {
  if (!r.lead_offer || !username) return;
  const h = `@${username}`;
  if (db.prepare('SELECT 1 FROM leads WHERE offer_id = ? AND lower(contact) = ?').get(r.lead_offer, h.toLowerCase())) return;
  try {
    createLead(r.lead_offer, h, dayKey(Date.now(), getSettings().timezone));
  } catch (e) {
    console.error('[instagram] add lead', e.message);
  }
}

async function onMessage(a, { peer, mid, text, first, username }) {
  if (isNotLead(a, peer, username)) return;
  // one automatic reply per message: a matching keyword first, else the welcome
  const kw = rulesOf(a, 'keyword').find((r) => matches(r, text));
  const r = kw || (first ? rulesOf(a, 'welcome')[0] : null);
  // whoever messages becomes a lead where a rule says so (the welcome's offer for anyone new)
  if (r) addLead(r, username);
  if (first) for (const w of rulesOf(a, 'welcome')) addLead(w, username);
  if (!r) return;
  // a keyword reply at most once a day per person; the welcome once ever
  const since = new Date(Date.now() - (r.kind === 'welcome' ? 3650 : 1) * 864e5).toISOString();
  if (db.prepare("SELECT 1 FROM ig_rule_runs WHERE rule_id = ? AND peer = ? AND status = 'sent' AND at > ?").get(r.id, peer, since)) return;
  if (!logRun(r, peer, mid, 'sending')) return;
  try {
    await send(peer, fill(r, username));
    db.prepare("UPDATE ig_rule_runs SET status = 'sent' WHERE rule_id = ? AND ref = ?").run(r.id, mid);
  } catch (e) {
    db.prepare("UPDATE ig_rule_runs SET status = 'failed', reason = ? WHERE rule_id = ? AND ref = ?").run(String(e.message).slice(0, 300), r.id, mid);
  }
}

async function onComment(a, { id, text, from }) {
  const userId = a.user_id;
  if (isNotLead(a, from.id, from.username)) return;
  const r = rulesOf(a, 'comment').find((x) => matches(x, text));
  if (!r || !logRun(r, String(from.id || ''), `comment:${id}`, 'sending')) return;
  addLead(r, from.username);
  try {
    // a "private reply": a DM to whoever left the comment
    const auth = await tokenFor(a);
    const out = await graph('POST', `${self(auth)}/messages`, {}, auth, { recipient: { comment_id: id }, message: { text: fill(r, from.username) } });
    const peer = String(out.recipient_id || from.id || '');
    if (peer) {
      save(a, { mid: out.message_id || `cmt-${id}`, peer, fromMe: true, text: fill(r, from.username), at: new Date().toISOString() });
      if (from.username) db.prepare("UPDATE ig_peers SET username = ? WHERE user_id = ? AND peer_id = ? AND username = ''").run(from.username, userId, peer);
    }
    db.prepare("UPDATE ig_rule_runs SET status = 'sent', peer = ? WHERE rule_id = ? AND ref = ?").run(peer, r.id, `comment:${id}`);
  } catch (e) {
    db.prepare("UPDATE ig_rule_runs SET status = 'failed', reason = ? WHERE rule_id = ? AND ref = ?").run(String(e.message).slice(0, 300), r.id, `comment:${id}`);
  }
}

/** Follow-ups that are due: their last message is unanswered, the wait has passed, and the 24 hours haven't. */
export async function followupTick() {
  for (const r of db.prepare("SELECT r.* FROM ig_rules r JOIN users u ON u.id = r.user_id WHERE r.kind = 'followup' AND r.enabled = 1 AND u.disabled = 0").all()) {
    await asUser(r.user_id, async () => {
      if (!r.ig_id || !byIg(r.ig_id)) return;
      const now = Date.now();
      const rows = db
        .prepare(
          `SELECT m.peer_id, m.mid, m.at, p.username FROM ig_messages m JOIN ig_peers p ON p.user_id = m.user_id AND p.peer_id = m.peer_id
           WHERE m.user_id = ? AND p.ig_id = ? AND p.not_lead = 0 AND m.from_me = 0 AND m.at <= ? AND m.at > ?
             AND m.at = (SELECT max(at) FROM ig_messages x WHERE x.user_id = m.user_id AND x.peer_id = m.peer_id)`
        )
        .all(r.user_id, r.ig_id, new Date(now - r.wait_minutes * 60e3).toISOString(), new Date(now - WINDOW_MS + 10 * 60e3).toISOString());
      for (const m of rows) {
        if (!logRun(r, m.peer_id, `fu:${m.mid}`, 'sending')) continue;
        try {
          await send(m.peer_id, fill(r, m.username));
          db.prepare("UPDATE ig_rule_runs SET status = 'sent' WHERE rule_id = ? AND ref = ?").run(r.id, `fu:${m.mid}`);
        } catch (e) {
          db.prepare("UPDATE ig_rule_runs SET status = 'failed', reason = ? WHERE rule_id = ? AND ref = ?").run(String(e.message).slice(0, 300), r.id, `fu:${m.mid}`);
        }
      }
    });
  }
}
let fuTimer = null;
export function startIgAutomations() {
  if (fuTimer || process.env.NO_AUTOMATIONS) return;
  fuTimer = setInterval(() => followupTick().catch((e) => console.error('[instagram] follow-ups', e.message)), 5 * 60e3);
}
