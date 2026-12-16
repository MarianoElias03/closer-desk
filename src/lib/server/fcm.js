import { createSign } from 'node:crypto';
import fs from 'node:fs';
import { db } from './db.js';

/**
 * Notifications on the Android app, through Firebase Cloud Messaging (FCM). Two settings turn it on:
 *   FIREBASE_SERVICE_ACCOUNT  the Firebase project's service account key (a path to the .json, or the
 *                             JSON itself): lets the server send
 *   FIREBASE_ANDROID_CONFIG   the app's google-services.json (a path, or the JSON): handed to the app so
 *                             it can register with Firebase (nothing secret: it's in every Android app)
 * Each phone signed in to Closer Desk sends its FCM token here; everything that notifies a user's
 * browsers (pushAll in push.js) also goes to their phones. A phone that signs out, or that Firebase
 * says has gone, is dropped.
 */
db.exec(`CREATE TABLE IF NOT EXISTS push_devices (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  device TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_seen TEXT NOT NULL
)`);

const env = process.env;
function readJson(v) {
  if (!v) return null;
  try {
    return JSON.parse(v.trim().startsWith('{') ? v : fs.readFileSync(v, 'utf8'));
  } catch (e) {
    console.error('[fcm] could not read', v.trim().startsWith('{') ? 'the JSON' : v, e.message);
    return null;
  }
}
let sa, appCfg;
const serviceAccount = () => (sa === undefined ? (sa = readJson(env.FIREBASE_SERVICE_ACCOUNT)) : sa);
export const fcmOn = () => !!(serviceAccount()?.private_key && serviceAccount()?.client_email && serviceAccount()?.project_id);

/** What the app needs to register with Firebase, or null when it isn't set up. */
export function appConfig() {
  if (appCfg === undefined) {
    const g = readJson(env.FIREBASE_ANDROID_CONFIG);
    const client = g?.client?.find((c) => c.client_info?.android_client_info?.package_name === 'app.closerdesk') || g?.client?.[0];
    appCfg =
      g && client
        ? { apiKey: client.api_key?.[0]?.current_key, appId: client.client_info?.mobilesdk_app_id, projectId: g.project_info?.project_id, senderId: g.project_info?.project_number }
        : null;
    if (appCfg && !Object.values(appCfg).every(Boolean)) appCfg = null;
  }
  return fcmOn() ? appCfg : null;
}

/** A phone signed in as this user: remember (or move) its token. */
export function saveDevice(userId, token, device = '') {
  const t = String(token || '');
  if (t.length < 20 || t.length > 4096) throw new Error("That isn't a notification token");
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO push_devices(token, user_id, device, created_at, last_seen) VALUES(?, ?, ?, ?, ?)
     ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, device = excluded.device, last_seen = excluded.last_seen`
  ).run(t, Number(userId), String(device).slice(0, 120), now, now);
}
/** A phone signing out: only its owner can drop it. */
export const removeDevice = (userId, token) => db.prepare('DELETE FROM push_devices WHERE token = ? AND user_id = ?').run(String(token), Number(userId)).changes;
export const deviceCount = (userId) => db.prepare('SELECT count(*) n FROM push_devices WHERE user_id = ?').get(Number(userId)).n;

// ---- sending ----
const b64url = (b) => Buffer.from(b).toString('base64url');
let access = null; // { token, exp }
async function accessToken() {
  if (access && Date.now() < access.exp - 60_000) return access.token;
  const s = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({ iss: s.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: s.token_uri || 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })
  );
  const sig = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(s.private_key).toString('base64url');
  const r = await fetch(s.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${sig}` }),
    signal: AbortSignal.timeout(15000)
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) throw new Error(`Firebase sign-in failed: ${j.error_description || j.error || r.status}`);
  access = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return access.token;
}

/** Send { title, body, url, tag } to a user's phones. Returns how many took it. */
export async function sendToPhones(userId, msg) {
  if (!fcmOn() || userId == null) return 0;
  const devices = db.prepare('SELECT token FROM push_devices WHERE user_id = ?').all(Number(userId));
  if (!devices.length) return 0;
  let token;
  try {
    token = await accessToken();
  } catch (e) {
    console.error('[fcm]', e.message);
    return 0;
  }
  const project = serviceAccount().project_id;
  let sent = 0;
  for (const d of devices) {
    try {
      // a data message: the app builds the notification itself, so a tap opens the right page
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(project)}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          message: {
            token: d.token,
            data: { title: String(msg.title || 'Closer Desk'), body: String(msg.body || ''), url: String(msg.url || '/dashboard'), tag: String(msg.tag || '') },
            android: { priority: 'HIGH', ttl: '86400s' }
          }
        }),
        signal: AbortSignal.timeout(15000)
      });
      if (r.ok) {
        sent++;
        continue;
      }
      const j = await r.json().catch(() => ({}));
      const code = j.error?.details?.find((x) => x.errorCode)?.errorCode || j.error?.status;
      // the app was uninstalled, or the token was replaced: forget it
      if (r.status === 404 || code === 'UNREGISTERED' || (code === 'INVALID_ARGUMENT' && /token/i.test(j.error?.message || ''))) db.prepare('DELETE FROM push_devices WHERE token = ?').run(d.token);
      else console.error('[fcm]', r.status, code || '', (j.error?.message || '').slice(0, 200));
    } catch (e) {
      console.error('[fcm]', e.message);
    }
  }
  return sent;
}
