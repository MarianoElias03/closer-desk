// Browser notifications (Web Push) without a library: VAPID (RFC 8292) to say who's sending, and
// aes128gcm (RFC 8291) to encrypt the message so only that browser can read it. Only outgoing
// requests to the browser's push service (Google's for Chrome); nothing has to reach Closer Desk.
import crypto from 'node:crypto';
import { db, getSettings, setSetting, ownRows, currentUser } from './db.js';
import { sendToPhones } from './fcm.js';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');

// ---------- VAPID keys (made once, kept in settings) ----------
function vapid() {
  let pem = getSettings()['push.vapidKey'];
  if (!pem) {
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    setSetting('push.vapidKey', pem);
  }
  const key = crypto.createPrivateKey(pem);
  const jwk = key.export({ format: 'jwk' });
  const pub = Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)]);
  return { key, pub: b64u(pub) };
}
export const publicKey = () => vapid().pub;

function vapidHeader(endpoint) {
  const { key, pub } = vapid();
  const aud = new URL(endpoint).origin;
  const sub = (process.env.APP_URL || process.env.ORIGIN || 'https://closer-desk.invalid').replace(/\/$/, '');
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub }));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${pub}`;
}

// ---------- RFC 8291 encryption ----------
// salt and asPrivate can be given for the RFC's test vector; normally they're random
export function encrypt(payload, p256dh, auth, { salt = crypto.randomBytes(16), asPrivate } = {}) {
  const uaPub = unb64u(p256dh);
  const ecdh = crypto.createECDH('prime256v1');
  if (asPrivate) ecdh.setPrivateKey(unb64u(asPrivate));
  else ecdh.generateKeys();
  const asPub = ecdh.getPublicKey();
  const secret = ecdh.computeSecret(uaPub);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', secret, unb64u(auth), keyInfo, 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, ct]);
}

// ---------- subscriptions ----------
export function saveSub(sub, userId, device = '') {
  const endpoint = String(sub?.endpoint || '');
  const { p256dh, auth } = sub?.keys || {};
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) throw new Error('That browser subscription is incomplete');
  db.prepare(
    `INSERT INTO push_subs(endpoint, p256dh, auth, user_id, device, created_at) VALUES(?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, user_id = excluded.user_id, device = excluded.device`
  ).run(endpoint, p256dh, auth, userId ?? null, String(device).slice(0, 120), new Date().toISOString());
}
export const removeSub = (endpoint) => db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(String(endpoint)).changes;
export const hasSub = (endpoint) => !!db.prepare(`SELECT 1 FROM push_subs WHERE endpoint = ? AND ${ownRows()}`).get(String(endpoint));
export const subCount = () => db.prepare(`SELECT count(*) n FROM push_subs WHERE ${ownRows()}`).get().n;

/** Send { title, body, url, tag } to the current user's subscribed browsers and their phones. Returns how many took it. */
export async function pushAll(msg) {
  const phones = sendToPhones(currentUser(), msg).catch(() => 0);
  const subs = db.prepare(`SELECT * FROM push_subs WHERE ${ownRows()}`).all();
  let sent = 0;
  for (const s of subs) {
    try {
      const r = await fetch(s.endpoint, {
        method: 'POST',
        headers: {
          authorization: vapidHeader(s.endpoint),
          'content-encoding': 'aes128gcm',
          'content-type': 'application/octet-stream',
          ttl: '86400',
          urgency: 'high'
        },
        body: encrypt(JSON.stringify(msg), s.p256dh, s.auth),
        signal: AbortSignal.timeout(15000)
      });
      if (r.status === 404 || r.status === 410) removeSub(s.endpoint); // the browser dropped it
      else if (r.ok) sent++;
      else console.error('[push]', r.status, (await r.text().catch(() => '')).slice(0, 200));
    } catch (e) {
      console.error('[push]', e.message);
    }
  }
  return sent + (await phones);
}
