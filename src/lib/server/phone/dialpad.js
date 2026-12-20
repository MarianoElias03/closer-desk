import crypto from 'node:crypto';
import { api, e164, isoFrom, quoteBigInts } from './util.js';

/**
 * Dialpad (https://developers.dialpad.com, API v2). A company admin makes an API key (Admin Settings >
 * My Company > Authentication > API Keys). For message text to come through, the key needs the
 * "message_content_export" scope; for recordings, "recordings_export". Connecting registers a webhook with
 * its own secret (every delivery is then a JWT signed with it, HS256) and subscribes it to your calls and
 * texts.
 */
const BASE = () => (process.env.DIALPAD_API_BASE || 'https://dialpad.com').replace(/\/$/, '');
const call = (c, method, path, body) =>
  api('Dialpad', `${BASE()}/api/v2${path}`, {
    method,
    headers: { authorization: `Bearer ${c.apiKey}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
// ids can be 64-bit: keep them as strings, and send them back as JSON numbers without losing digits
const idJson = (obj) => JSON.stringify(obj).replace(/"__id:(\d+)"/g, '$1');
const asId = (v) => (v == null ? undefined : `__id:${v}`);

export default {
  key: 'dialpad',
  name: 'Dialpad',
  fields: [{ key: 'apiKey', label: 'API key', secret: true }],
  help: 'A Dialpad company admin makes the key: Admin Settings, My Company, Authentication, API Keys. Give it the message_content_export and recordings_export scopes so texts and recordings come through.',
  caps: { dialer: 'dialpad', sms: true, calls: true, recordings: true, autoWebhook: true },

  async connect(c, hookUrl) {
    // "me" works for keys tied to a user; a company key may have none, so then it's company-wide
    const me = await call(c, 'GET', '/users/me').catch(async (e) => {
      if (e.status === 401 || e.status === 403) {
        // a bad key: check it on something every key can read
        await call(c, 'GET', '/company');
      }
      return {};
    });
    const secret = crypto.randomBytes(24).toString('base64url');
    const hook = await call(c, 'POST', '/webhooks', { hook_url: hookUrl, secret });
    const endpoint = String(hook.id);
    const target = me.id ? { target_type: 'user', target_id: asId(me.id) } : {};
    const post = (path, body) =>
      api('Dialpad', `${BASE()}/api/v2${path}`, { method: 'POST', headers: { authorization: `Bearer ${c.apiKey}`, 'content-type': 'application/json' }, body: idJson(body) });
    const callSub = await post('/subscriptions/call', { endpoint_id: asId(endpoint), call_states: ['hangup', 'recording'], enabled: true, ...target });
    const smsSub = await post('/subscriptions/sms', { endpoint_id: asId(endpoint), direction: 'all', enabled: true, ...target });
    const numbers = (me.phone_numbers || []).map((n) => ({ id: n, number: e164(n), name: me.display_name || '' }));
    return {
      account: me.display_name || me.emails?.[0] || 'Dialpad',
      numbers,
      meta: { userId: me.id ? String(me.id) : null, webhookId: endpoint, callSub: callSub.id ? String(callSub.id) : null, smsSub: smsSub.id ? String(smsSub.id) : null },
      secret
    };
  },

  async disconnect(c, meta) {
    if (meta.callSub) await call(c, 'DELETE', `/subscriptions/call/${meta.callSub}`).catch(() => {});
    if (meta.smsSub) await call(c, 'DELETE', `/subscriptions/sms/${meta.smsSub}`).catch(() => {});
    if (meta.webhookId) await call(c, 'DELETE', `/webhooks/${meta.webhookId}`).catch(() => {});
  },

  async sendSms(c, meta, { from, to, text }) {
    const body = { to_numbers: [to], text, infer_country_code: false };
    if (from) body.from_number = from;
    if (meta.userId) body.user_id = asId(meta.userId);
    const m = await api('Dialpad', `${BASE()}/api/v2/sms`, { method: 'POST', headers: { authorization: `Bearer ${c.apiKey}`, 'content-type': 'application/json' }, body: idJson(body) });
    return { id: String(m.id || ''), from: from || meta.numbers?.[0]?.number || '', at: isoFrom(m.created_date) };
  },

  parse(raw, _headers, inst) {
    const t = raw.trim();
    let j;
    if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(t)) {
      const [h, p, s] = t.split('.');
      const want = b64url(crypto.createHmac('sha256', inst.secret || '').update(`${h}.${p}`).digest());
      if (!inst.secret || s.length !== want.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want)))
        throw Object.assign(new Error('Dialpad: signature did not match'), { status: 401 });
      j = JSON.parse(quoteBigInts(Buffer.from(p.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')));
    } else {
      // we always register with a secret, so an unsigned delivery isn't from our webhook
      throw Object.assign(new Error('Dialpad: delivery was not signed'), { status: 401 });
    }
    if (j.call_id != null && j.state) {
      if (j.state !== 'hangup' && j.state !== 'recording') return [];
      const rec = (j.recording_details || []).find((r) => r.url) || null;
      return [
        {
          kind: 'call',
          id: String(j.call_id),
          direction: j.direction === 'inbound' ? 'inbound' : 'outbound',
          peer: e164(j.external_number),
          ours: e164(j.internal_number),
          at: isoFrom(j.date_started || j.date_connected || j.event_timestamp),
          duration: Math.round((Number(j.duration) || 0) / 1000),
          recordingUrl: rec?.url || (Array.isArray(j.recording_url) ? j.recording_url[0] : j.recording_url) || null,
          recordingAuth: true
        }
      ];
    }
    if (j.id != null && (j.from_number || j.to_number)) {
      const inbound = j.direction === 'inbound';
      const to = Array.isArray(j.to_number) ? j.to_number[0] : j.to_number;
      return [
        {
          kind: 'sms',
          id: String(j.id),
          direction: inbound ? 'inbound' : 'outbound',
          peer: e164(inbound ? j.from_number : to),
          ours: e164(inbound ? to : j.from_number),
          text: j.text ?? (j.mms ? '[Picture]' : '[Text, but the API key can’t read message content: add the message_content_export scope]'),
          at: isoFrom(j.created_date || j.event_timestamp)
        }
      ];
    }
    return [];
  },

  recordingHeaders: (c) => ({ authorization: `Bearer ${c.apiKey}` })
};
