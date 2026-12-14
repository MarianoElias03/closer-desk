import tls from 'node:tls';
import net from 'node:net';
import fs from 'node:fs';
import { randomBytes, sign } from 'node:crypto';

/**
 * Emails Closer Desk itself sends (sign-up codes, password resets), from one address of yours. Two ways:
 *
 * 1. Gmail API with a Google Workspace service account (works where hosts block mail ports, like
 *    DigitalOcean): GMAIL_SERVICE_ACCOUNT=path to the service account's JSON key, GMAIL_SENDER=the
 *    Workspace address it sends as. The service account needs domain-wide delegation for the scope
 *    https://www.googleapis.com/auth/gmail.send (Workspace admin > Security > API controls).
 * 2. SMTP: SMTP_HOST, SMTP_PORT (465), SMTP_USER, SMTP_PASS (Gmail: an app password).
 *
 * MAIL_FROM="Closer Desk <address>" sets the name people see. With neither set up (or MAIL_STUB=1)
 * nothing is sent: the email is printed to the server log, so sign-up and resets can be tried first.
 */
const env = process.env;
const gmailOn = () => !!(env.GMAIL_SERVICE_ACCOUNT && env.GMAIL_SENDER);
export const mailOn = () => (gmailOn() || !!env.SMTP_HOST) && env.MAIL_STUB !== '1';
export const mailFrom = () => env.MAIL_FROM || (gmailOn() ? `Closer Desk <${env.GMAIL_SENDER}>` : env.SMTP_USER) || 'Closer Desk <noreply@localhost>';

// ---------- Gmail API (service account, domain-wide delegation) ----------
const TOKEN_URL = () => env.GMAIL_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const SEND_URL = () => env.GMAIL_SEND_URL || 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const b64url = (b) => Buffer.from(b).toString('base64url');
let gToken = { value: null, exp: 0 };

function serviceAccount() {
  let key;
  try {
    key = JSON.parse(fs.readFileSync(env.GMAIL_SERVICE_ACCOUNT, 'utf8'));
  } catch (e) {
    throw new Error(`Can't read the Gmail service account key (${env.GMAIL_SERVICE_ACCOUNT}): ${e.message}`);
  }
  if (!key.client_email || !key.private_key) throw new Error('The Gmail service account key is missing client_email or private_key');
  return key;
}

async function gmailToken() {
  if (gToken.value && Date.now() < gToken.exp - 60_000) return gToken.value;
  const key = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({ iss: key.client_email, sub: env.GMAIL_SENDER, scope: 'https://www.googleapis.com/auth/gmail.send', aud: TOKEN_URL(), iat: now, exp: now + 3600 })
  );
  const sig = sign('RSA-SHA256', Buffer.from(`${head}.${claims}`), key.private_key).toString('base64url');
  const r = await fetch(TOKEN_URL(), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${sig}` }),
    signal: AbortSignal.timeout(20000)
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) {
    const why = j.error_description || j.error || r.status;
    throw new Error(
      /unauthorized_client|not authorized/i.test(String(why))
        ? `Google refused: the service account isn't allowed to send as ${env.GMAIL_SENDER} yet. Add its client ID with the gmail.send scope under Workspace admin > Security > API controls > Domain-wide delegation.`
        : `Google sign-in for email failed: ${why}`
    );
  }
  gToken = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return gToken.value;
}

async function gmailSend(raw) {
  const r = await fetch(SEND_URL(), {
    method: 'POST',
    headers: { authorization: `Bearer ${await gmailToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ raw: b64url(raw) }),
    signal: AbortSignal.timeout(20000)
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) gToken = { value: null, exp: 0 };
    throw new Error(`Gmail said: ${j.error?.message || r.status}`);
  }
}

const crlf = (s) => s.replace(/\r?\n/g, '\r\n');
const word = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`);
const b64 = (s) => Buffer.from(s).toString('base64').replace(/.{76}/g, '$&\r\n');
const addrOf = (s) => (String(s).match(/<([^>]+)>/)?.[1] || String(s)).trim();

function build({ from, to, subject, text, html }) {
  const alt = `alt_${randomBytes(8).toString('hex')}`;
  const host = addrOf(from).split('@')[1] || 'closerdesk';
  const name = String(from).match(/^\s*"?([^"<]+?)"?\s*</)?.[1];
  return crlf(
    [
      `From: ${name ? `${word(name)} <${addrOf(from)}>` : addrOf(from)}`,
      `To: ${to}`,
      `Subject: ${word(subject)}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${randomBytes(12).toString('hex')}@${host}>`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${alt}"`,
      '',
      `--${alt}`,
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      b64(text),
      `--${alt}`,
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      b64(html || text),
      `--${alt}--`,
      ''
    ].join('\n')
  );
}

/** One SMTP conversation: connect, sign in, send, quit. */
function smtp(from, to, data) {
  return new Promise((resolve, reject) => {
    const port = Number(env.SMTP_PORT || 465);
    const secure = env.SMTP_SECURE ? env.SMTP_SECURE !== '0' : port === 465;
    const sock = secure ? tls.connect({ host: env.SMTP_HOST, port, servername: env.SMTP_HOST }) : net.connect({ host: env.SMTP_HOST, port });
    sock.setTimeout(20000, () => sock.destroy(new Error('The email server took too long')));
    let buf = '';
    let waiting = null;
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      // a reply is done when a line has "NNN " (not "NNN-")
      const lines = buf.split('\r\n');
      const last = lines.findIndex((l) => /^\d{3} /.test(l));
      if (last === -1 || !waiting) return;
      const reply = lines.slice(0, last + 1).join('\n');
      buf = lines.slice(last + 1).join('\r\n');
      const w = waiting;
      waiting = null;
      w(reply);
    });
    sock.on('error', (e) => reject(new Error(`Email server: ${e.message}`)));
    const read = () => new Promise((r) => (waiting = r));
    const step = async (cmd, want) => {
      if (cmd != null) sock.write(cmd + '\r\n');
      const reply = await read();
      if (!want.includes(Number(reply.slice(0, 3)))) throw new Error(`Email server said: ${reply.split('\n').at(-1).slice(0, 200)}`);
      return reply;
    };
    (async () => {
      await step(null, [220]);
      await step(`EHLO ${addrOf(from).split('@')[1] || 'localhost'}`, [250]);
      if (env.SMTP_USER) {
        await step('AUTH LOGIN', [334]);
        await step(Buffer.from(env.SMTP_USER).toString('base64'), [334]);
        await step(Buffer.from(env.SMTP_PASS || '').toString('base64'), [235]);
      }
      await step(`MAIL FROM:<${addrOf(from)}>`, [250]);
      await step(`RCPT TO:<${addrOf(to)}>`, [250, 251]);
      await step('DATA', [354]);
      // a line that starts with a dot gets another dot (SMTP's end marker is a lone dot)
      await step(data.replace(/\r\n\./g, '\r\n..') + '\r\n.', [250]);
      sock.write('QUIT\r\n');
      sock.end();
    })().then(resolve, (e) => {
      sock.destroy();
      reject(e);
    });
  });
}

export const stubbed = []; // what test mode "sent", newest last (tests read it)

/** Send { to, subject, text, html }. In test mode it's logged instead. */
export async function systemMail({ to, subject, text, html }) {
  const from = mailFrom();
  if (!mailOn()) {
    stubbed.push({ to, subject, text });
    if (stubbed.length > 50) stubbed.shift();
    console.log(`[mail] TEST MODE, not sent. To ${to}: ${subject}\n${text}`);
    return { stub: true };
  }
  const msg = build({ from, to, subject, text, html });
  if (gmailOn()) await gmailSend(msg);
  else await smtp(from, to, msg);
  return { sent: true };
}

/** A plain, branded email body: a heading, a few lines, an optional button or big code. */
export function emailBody({ heading, lines = [], button, code, footer }) {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;color:#111;max-width:480px">
<p style="font-size:20px;font-weight:800;margin:0 0 12px">${esc(heading)}</p>
${lines.map((l) => `<p style="margin:0 0 12px;line-height:1.5">${esc(l)}</p>`).join('\n')}
${code ? `<p style="font-size:32px;font-weight:800;letter-spacing:6px;margin:8px 0 16px">${esc(code)}</p>` : ''}
${button ? `<p style="margin:8px 0 16px"><a href="${esc(button.url)}" style="display:inline-block;background:#1b2330;color:#fff;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:10px">${esc(button.label)}</a></p><p style="margin:0 0 12px;font-size:13px;color:#555">Or open this link: ${esc(button.url)}</p>` : ''}
${footer ? `<p style="margin:16px 0 0;font-size:13px;color:#666">${esc(footer)}</p>` : ''}
</div>`;
  const text = [heading, '', ...lines, ...(code ? ['', code] : []), ...(button ? ['', `${button.label}: ${button.url}`] : []), ...(footer ? ['', footer] : [])].join('\n');
  return { html, text };
}
