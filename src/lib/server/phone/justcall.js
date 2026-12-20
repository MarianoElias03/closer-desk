import crypto from 'node:crypto';
import { api, e164, isoFrom } from './util.js';

/**
 * JustCall (https://developer.justcall.io, API v2.1). Each account pastes its API key and secret (JustCall
 * > profile > APIs and Webhooks; needs the Team plan). JustCall's webhooks are set in its dashboard, so the
 * setup card shows the URL to paste and the events to tick. The secret token in that URL is what proves a
 * delivery is real; JustCall's own signature is checked too when it's there.
 */
const BASE = () => (process.env.JUSTCALL_API_BASE || 'https://api.justcall.io').replace(/\/$/, '');
const call = (c, method, path, body) =>
  api('JustCall', `${BASE()}/v2.1${path}`, {
    method,
    headers: { authorization: `${c.apiKey}:${c.apiSecret}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
const utc = (date, time) => (date ? isoFrom(`${date}T${time || '00:00:00'}Z`) : new Date().toISOString());
const dir = (v) => (/^in/i.test(String(v || '')) ? 'inbound' : 'outbound');

export default {
  key: 'justcall',
  name: 'JustCall',
  fields: [
    { key: 'apiKey', label: 'API key' },
    { key: 'apiSecret', label: 'API secret', secret: true }
  ],
  help: 'In JustCall open your profile, APIs and Webhooks, and copy the API key and secret. API access needs the Team plan.',
  webhookHelp: 'In JustCall, APIs and Webhooks, Webhook Settings: paste this URL and tick call.completed, sms.received and sms.sent.',
  caps: { dialer: 'justcall', sms: true, calls: true, recordings: true, autoWebhook: false },

  async connect(c) {
    const r = await call(c, 'GET', '/phone-numbers?per_page=100');
    const numbers = (r.data || []).map((n) => ({ id: String(n.id), number: e164(n.justcall_number), name: n.justcall_line_name || n.friendly_number || '', sms: n.capabilities?.sms !== 'No' }));
    return { account: numbers[0]?.name || 'JustCall', numbers, meta: {} };
  },

  async disconnect() {},

  async sendSms(c, meta, { from, to, text }) {
    const num = meta.numbers?.find((n) => n.number === from) || meta.numbers?.find((n) => n.sms) || meta.numbers?.[0];
    if (!num) throw new Error('JustCall: no number to send from');
    const m = await call(c, 'POST', '/texts/new', { justcall_number: num.number, contact_number: to, body: text });
    const d = m.data || m;
    return { id: String(d.id || ''), from: num.number, at: utc(d.sms_date, d.sms_time) };
  },

  parse(raw, headers, inst, hookUrl) {
    const j = JSON.parse(raw);
    const sig = headers.get('x-justcall-signature');
    const ts = headers.get('x-justcall-request-timestamp');
    if (sig && ts && inst.config.apiSecret) {
      // their documented recipe: HMAC-SHA256(secret, secret|urlencoded webhook url|type|timestamp)
      const s = inst.config.apiSecret;
      const want = crypto.createHmac('sha256', s).update(`${s}|${encodeURIComponent(hookUrl)}|${j.type}|${ts}`).digest('hex');
      if (want !== sig) console.error('[justcall] signature did not match (the URL token was right, so it was accepted)');
    }
    const d = j.data || {};
    if (j.type === 'call.completed') {
      return [
        {
          kind: 'call',
          id: String(d.id),
          direction: dir(d.call_info?.direction),
          peer: e164(d.contact_number),
          ours: e164(d.justcall_number),
          at: utc(d.call_date, d.call_time),
          duration: Number(d.call_duration?.total_duration ?? d.call_duration?.conversation_time ?? 0) || 0,
          recordingUrl: d.call_info?.recording || null
        }
      ];
    }
    if (j.type === 'sms.received' || j.type === 'sms.sent' || j.type === 'sms.sent_received') {
      return [
        {
          kind: 'sms',
          id: String(d.id),
          direction: j.type === 'sms.received' ? 'inbound' : j.type === 'sms.sent' ? 'outbound' : dir(d.direction),
          peer: e164(d.contact_number),
          ours: e164(d.justcall_number),
          text: d.sms_info?.body || (d.sms_info?.mms?.length ? '[Picture]' : ''),
          at: utc(d.sms_date, d.sms_time)
        }
      ];
    }
    return [];
  }
};
