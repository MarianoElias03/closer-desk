import { api, e164, isoFrom } from './util.js';

/**
 * Aircall (https://developer.aircall.io). Each account pastes its API ID and token (Aircall Dashboard >
 * Integrations & API > API keys; direct API access needs the Professional plan). Connecting checks the
 * key, lists the numbers and registers a webhook for calls and texts; Aircall signs nothing, but puts the
 * webhook's token in every delivery, which is checked. Texts go through "agent conversations", so they
 * show in the Aircall app too.
 */
const BASE = () => (process.env.AIRCALL_API_BASE || 'https://api.aircall.io').replace(/\/$/, '');
const auth = (c) => ({ authorization: 'Basic ' + Buffer.from(`${c.apiId}:${c.apiToken}`).toString('base64') });
const call = (c, method, path, body) =>
  api('Aircall', `${BASE()}/v1${path}`, { method, headers: { ...auth(c), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });

export default {
  key: 'aircall',
  name: 'Aircall',
  fields: [
    { key: 'apiId', label: 'API ID' },
    { key: 'apiToken', label: 'API token', secret: true }
  ],
  help: 'In Aircall go to Dashboard, Integrations & API, API keys, and generate a key. API access needs the Professional plan.',
  caps: { dialer: 'aircall', sms: true, calls: true, recordings: true, autoWebhook: true },

  async connect(c, hookUrl) {
    const nums = await call(c, 'GET', '/numbers?per_page=50');
    const numbers = (nums.numbers || []).map((n) => ({ id: String(n.id), number: e164(n.e164_digits || n.digits), name: n.name || '' }));
    const w = await call(c, 'POST', '/webhooks', {
      custom_name: 'Closer Desk',
      url: hookUrl,
      events: ['call.ended', 'call.comm_assets_generated', 'message.received', 'message.sent']
    });
    const hook = w.webhook || w;
    return { account: numbers[0]?.name || 'Aircall', numbers, meta: { webhookId: hook.webhook_id || hook.id, token: hook.token } };
  },

  async disconnect(c, meta) {
    if (meta.webhookId) await call(c, 'DELETE', `/webhooks/${encodeURIComponent(meta.webhookId)}`).catch(() => {});
  },

  async sendSms(c, meta, { from, to, text }) {
    const num = meta.numbers?.find((n) => n.number === from) || meta.numbers?.[0];
    if (!num) throw new Error('Aircall: no number to send from');
    const m = await call(c, 'POST', `/numbers/${encodeURIComponent(num.id)}/messages/native/send`, { to, body: text });
    return { id: String(m.id || ''), from: num.number, at: isoFrom(m.created_at) };
  },

  parse(raw, _headers, inst) {
    const j = JSON.parse(raw);
    if (!inst.meta.token || j.token !== inst.meta.token) throw Object.assign(new Error('Aircall: token did not match'), { status: 401 });
    const ev = j.event || j.event_name;
    const d = j.data || {};
    if (ev === 'call.ended' || ev === 'call.comm_assets_generated') {
      return [
        {
          kind: 'call',
          id: String(d.id),
          direction: d.direction === 'inbound' ? 'inbound' : 'outbound',
          peer: e164(d.raw_digits),
          ours: e164(d.number?.e164_digits || d.number?.digits),
          at: isoFrom(d.started_at),
          duration: Number(d.duration) || 0,
          answered: !!d.answered_at,
          // a direct mp3 link, good for an hour ('asset' is a web page, not the audio)
          recordingUrl: typeof d.recording === 'string' ? d.recording : null
        }
      ];
    }
    if ((ev === 'message.received' || ev === 'message.sent') && d.channel !== 'whatsapp') {
      return [
        {
          kind: 'sms',
          id: String(d.id),
          direction: ev === 'message.received' ? 'inbound' : 'outbound',
          peer: e164(d.external_number || d.raw_digits),
          ours: e164(d.number?.e164_digits || d.number?.digits),
          text: d.body || (d.media_details?.length ? '[Picture]' : ''),
          at: isoFrom(d.created_at)
        }
      ];
    }
    return [];
  }
};
