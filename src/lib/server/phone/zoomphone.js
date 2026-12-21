import crypto from 'node:crypto';
import { api, e164, isoFrom } from './util.js';

/**
 * Zoom Phone. Call buttons open the number in the Zoom app (zoomphonecall://), which places it from your
 * Zoom Phone number; that part needs nothing pasted.
 *
 * Calls and recordings coming back need a Server-to-Server OAuth app the account makes in the Zoom App
 * Marketplace (Account ID, Client ID, Client secret) with an event subscription pointed at our webhook. The
 * subscription's Secret Token signs every delivery (x-zm-signature = v0=HMAC(token, "v0:<timestamp>:<body>"))
 * and answers Zoom's URL check. Events: phone.recording_completed (calls with a recording) and the call log
 * events (calls without one), joined up by Zoom's call_id. Recordings download with the app's access token.
 * Texts aren't offered: Zoom has no API we could confirm for sending them.
 */
const OAUTH = () => (process.env.ZOOM_OAUTH_BASE || 'https://zoom.us').replace(/\/$/, '');
const tokens = new Map(); // clientId -> { token, until }

async function accessToken(c) {
  const hit = tokens.get(c.clientId);
  if (hit && hit.until > Date.now() + 60e3) return hit.token;
  const j = await api('Zoom', `${OAUTH()}/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(c.accountId)}`, {
    method: 'POST',
    headers: { authorization: 'Basic ' + Buffer.from(`${c.clientId}:${c.clientSecret}`).toString('base64'), 'content-type': 'application/x-www-form-urlencoded' }
  });
  if (!j.access_token) throw new Error('Zoom: no access token came back. Check the Account ID, Client ID and secret.');
  tokens.set(c.clientId, { token: j.access_token, until: Date.now() + (Number(j.expires_in) || 3600) * 1000 });
  return j.access_token;
}

const API_FIELDS = ['accountId', 'clientId', 'clientSecret', 'webhookSecret'];
const hmac = (key, msg) => crypto.createHmac('sha256', key).update(msg).digest('hex');
const pick = (o, ...keys) => keys.map((k) => o?.[k]).find((v) => v != null && v !== '') ?? '';

/** One Zoom call (a recording, a call log or a call element) in our shape. Our side is the Zoom user. */
function toCall(r, recording) {
  const inbound = String(r.direction || '').toLowerCase() === 'inbound';
  const caller = pick(r, 'caller_number', 'caller_did_number', 'caller_ext_number');
  const callee = pick(r, 'callee_number', 'callee_did_number', 'callee_ext_number');
  const start = r.date_time || r.start_time;
  let duration = Number(r.duration ?? r.talk_time) || 0;
  if (!duration && r.end_time && start) duration = Math.max(0, Math.round((Date.parse(r.end_time) - Date.parse(start)) / 1000));
  const id = String(r.call_id || r.call_history_uuid || r.id || '');
  if (!id) return null;
  return {
    kind: 'call',
    id,
    direction: inbound ? 'inbound' : 'outbound',
    peer: e164(inbound ? caller : callee),
    ours: e164(inbound ? callee : caller),
    at: isoFrom(start),
    duration,
    answered: r.result ? /answer|connect|record/i.test(String(r.result)) : true,
    recordingUrl: recording ? r.download_url || null : null,
    recordingAuth: true
  };
}

export default {
  key: 'zoomphone',
  name: 'Zoom Phone',
  fields: [
    { key: 'accountId', label: 'Account ID', optional: true },
    { key: 'clientId', label: 'Client ID', optional: true },
    { key: 'clientSecret', label: 'Client secret', secret: true, optional: true },
    { key: 'webhookSecret', label: 'Secret token (Event Subscriptions)', secret: true, optional: true }
  ],
  help: 'Calling only needs the Zoom app, signed in with your Zoom Phone account: leave these empty. To get calls and recordings back too, a Zoom admin makes a Server-to-Server OAuth app in the Zoom App Marketplace with the Zoom Phone scopes for call logs and recordings, and pastes its Account ID, Client ID, Client secret and the Event Subscriptions secret token here.',
  webhookHelp: 'In your Zoom app, Features, Event Subscriptions: add a subscription with this URL, tick "Recording completed" and the call log completed events under Phone, then press Validate.',
  caps: { dialer: 'zoom', sms: false, calls: true, recordings: true, autoWebhook: false },
  /** Without the Zoom app's details there's nothing coming back, so no webhook URL to show. */
  usesWebhook: (c) => API_FIELDS.every((k) => c?.[k]),

  async connect(c) {
    const filled = API_FIELDS.filter((k) => c[k]);
    if (!filled.length) return { account: 'Zoom app', numbers: [], meta: { api: false } };
    if (filled.length < API_FIELDS.length) throw new Error('Add all four Zoom details to get calls and recordings back, or leave them all empty to only call');
    tokens.delete(c.clientId);
    await accessToken(c);
    return { account: 'Zoom Phone', numbers: [], meta: { api: true } };
  },
  async disconnect(c) {
    if (c?.clientId) tokens.delete(c.clientId);
  },
  async sendSms() {
    throw new Error('Zoom Phone texts can’t be sent from Closer Desk. Use the Zoom app.');
  },

  /** Zoom's URL check wants its plainToken back, signed with the secret token. */
  reply(raw, _headers, inst) {
    let j;
    try {
      j = JSON.parse(raw);
    } catch {
      return null;
    }
    if (j.event !== 'endpoint.url_validation') return null;
    const plainToken = String(j.payload?.plainToken || '');
    if (!plainToken || !inst.config.webhookSecret) throw Object.assign(new Error('Zoom: add the secret token in Closer Desk first'), { status: 401 });
    return { plainToken, encryptedToken: hmac(inst.config.webhookSecret, plainToken) };
  },

  parse(raw, headers, inst) {
    const secret = inst.config.webhookSecret;
    const sig = headers.get('x-zm-signature') || '';
    const ts = headers.get('x-zm-request-timestamp') || '';
    const want = secret ? 'v0=' + hmac(secret, `v0:${ts}:${raw}`) : '';
    if (!secret || sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want)))
      throw Object.assign(new Error('Zoom: signature did not match'), { status: 401 });
    const j = JSON.parse(raw);
    const o = j.payload?.object || {};
    if (j.event === 'phone.recording_completed') return (o.recordings || []).map((r) => toCall(r, true)).filter(Boolean);
    if (/^phone\.(caller|callee)_call_(log|history)_completed$/.test(j.event)) return (o.call_logs || []).map((r) => toCall(r, false)).filter(Boolean);
    if (/^phone\.(caller|callee)_call_element_completed$/.test(j.event)) return (o.call_elements || []).map((r) => toCall(r, false)).filter(Boolean);
    return [];
  },

  async recordingHeaders(c) {
    return { authorization: `Bearer ${await accessToken(c)}` };
  }
};
