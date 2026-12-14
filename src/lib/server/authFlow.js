import { newEmailCode, newPasswordReset } from './auth.js';
import { systemMail, emailBody } from './sysmail.js';

/** The visitor's IP: the last address the proxy (Caddy / Tailscale) added, else the socket's. */
export function clientIp(event) {
  const xff = event.request.headers.get('x-forwarded-for');
  if (xff) return xff.split(',').at(-1).trim();
  try {
    return event.getClientAddress();
  } catch {
    return 'unknown';
  }
}

const appUrl = (event) => (process.env.APP_URL || process.env.ORIGIN || event.url.origin).replace(/\/$/, '');

/** Cloudflare Turnstile (the "are you human" check) when TURNSTILE_SECRET is set; otherwise always passes. */
export const turnstileSiteKey = () => (process.env.TURNSTILE_SECRET ? process.env.TURNSTILE_SITE_KEY || '' : '');
export async function humanCheck(token, ip) {
  if (!process.env.TURNSTILE_SECRET) return true;
  if (!token) return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret: process.env.TURNSTILE_SECRET, response: String(token), remoteip: ip }),
      signal: AbortSignal.timeout(10000)
    });
    return !!(await r.json()).success;
  } catch {
    return false;
  }
}

/** Email the 6-digit code that confirms an address. */
export async function sendCode(userId) {
  const { to, code, minutes } = newEmailCode(userId);
  const { text, html } = emailBody({
    heading: 'Your Closer Desk code',
    lines: ['Enter this code to confirm your email address.'],
    code,
    footer: `It works for ${minutes} minutes. If you didn't ask for it, you can ignore this email.`
  });
  await systemMail({ to, subject: `${code} is your Closer Desk code`, text, html });
  return to;
}

/** Email a reset link, if there's an account with that confirmed email (quietly nothing otherwise). */
export async function sendReset(email, event) {
  const r = newPasswordReset(email);
  if (!r) return;
  const { text, html } = emailBody({
    heading: 'Reset your Closer Desk password',
    lines: ['Someone (hopefully you) asked to reset the password for this account.'],
    button: { label: 'Choose a new password', url: `${appUrl(event)}/reset?t=${r.token}` },
    footer: `The link works once, for ${r.minutes} minutes. If you didn't ask for this, ignore this email and your password stays the same.`
  });
  await systemMail({ to: r.to, subject: 'Reset your Closer Desk password', text, html });
}
