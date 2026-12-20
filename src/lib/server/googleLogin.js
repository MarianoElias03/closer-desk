import { randomBytes, createHash } from 'node:crypto';
import { db } from './db.js';
import { signupMode, startSession, allow } from './auth.js';
import { teamForInvite, joinTeam } from './teams.js';

/**
 * "Continue with Google" for signing in and signing up. Asks Google only for the person's name and email
 * (openid email profile), which needs no Google review. Uses the same OAuth client and return address as
 * Connect Google (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REDIRECT_URI ending in
 * /api/google/callback); the return page tells the two apart by the one-time state.
 *
 * Who it signs in:
 * - the account already linked to that Google account, or
 * - the account whose confirmed email is the same (Google has confirmed it too), which it then links, or
 * - a new account, when sign-up is open or they came from a team or account invite link.
 */
const env = process.env;
const AUTH_URL = () => env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = () => env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';

const has = (t, c) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c);
if (!has('users', 'google_sub')) db.exec('ALTER TABLE users ADD COLUMN google_sub TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_google ON users(google_sub) WHERE google_sub IS NOT NULL');

export function googleLoginOn() {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REDIRECT_URI) return false;
  try {
    return new URL(env.GOOGLE_REDIRECT_URI).pathname === '/api/google/callback';
  } catch {
    return false;
  }
}

const sha = (t) => createHash('sha256').update(String(t)).digest('hex');
const states = new Map(); // state -> { at, next, team, invite, device }
export const isLoginState = (s) => !!s && states.has(s);

/** The Google address to send someone to. */
export function loginUrl({ next = '/dashboard', team = '', invite = '', device = '' } = {}) {
  const state = randomBytes(16).toString('hex');
  const now = Date.now();
  for (const [k, v] of states) if (now - v.at > 15 * 60_000) states.delete(k);
  states.set(state, { at: now, next: next.startsWith('/') && !next.startsWith('//') && next !== '/' ? next : '/dashboard', team, invite, device: String(device).slice(0, 80) });
  const u = new URL(AUTH_URL());
  u.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
    state
  });
  return u.toString();
}

const username = (email) => {
  const base = (email.split('@')[0].replace(/[^A-Za-z0-9._-]/g, '').slice(0, 30) || 'closer').padEnd(2, '0');
  for (let i = 0; i < 1000; i++) {
    const n = i ? `${base}${i + 1}` : base;
    if (!db.prepare('SELECT 1 FROM users WHERE username = ?').get(n)) return n;
  }
  return `${base}${randomBytes(3).toString('hex')}`;
};

/**
 * Finish "Continue with Google": swap the code for who they are, then sign in (or make the account).
 * Returns { token, next } for the session cookie and where to go.
 */
export async function finishLogin(state, code, ip) {
  const st = states.get(state);
  states.delete(state);
  if (!st || Date.now() - st.at > 15 * 60_000) throw new Error('That Google sign-in expired. Try again.');
  if (!allow(`google:${ip}`, 30, 3600e3)) throw new Error('Too many sign-ins from here. Try again in an hour.');
  const r = await fetch(TOKEN_URL(), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, code, grant_type: 'authorization_code', redirect_uri: env.GOOGLE_REDIRECT_URI }),
    signal: AbortSignal.timeout(20000)
  });
  const j = await r.json().catch(() => ({}));
  // the ID token comes straight from Google's token endpoint over HTTPS, so its claims can be read as is
  const c = JSON.parse(Buffer.from(String(j.id_token || '').split('.')[1] || '', 'base64url').toString() || '{}');
  if (!c.sub || !c.email) throw new Error(`Google didn't say who you are${j.error ? ` (${j.error_description || j.error})` : ''}. Try again.`);
  if (c.aud !== env.GOOGLE_CLIENT_ID || !/^(https:\/\/)?accounts\.google\.com$/.test(c.iss || '')) throw new Error("That sign-in wasn't for Closer Desk. Try again.");
  if (c.email_verified === false || c.email_verified === 'false') throw new Error("Google hasn't confirmed that email address yet.");
  const email = String(c.email).toLowerCase();
  const now = new Date().toISOString();

  let user = db.prepare('SELECT * FROM users WHERE google_sub = ?').get(String(c.sub));
  if (!user) {
    const byEmail = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (byEmail && byEmail.email_verified_at) {
      db.prepare('UPDATE users SET google_sub = ? WHERE id = ?').run(String(c.sub), byEmail.id);
      user = byEmail;
    } else {
      const team = st.team ? teamForInvite(st.team) : null;
      const invite = st.invite ? db.prepare("SELECT id FROM invites WHERE id = ? AND used_by IS NULL AND expires_at > ?").get(sha(st.invite), now) : null;
      if (signupMode() !== 'open' && !team && !invite) throw new Error(signupMode() === 'invite' ? 'Sign-up is by invite only right now.' : 'Sign-up is closed right now.');
      user = db.transaction(() => {
        // an unconfirmed sign-up with this email is replaced: Google has confirmed the address
        if (byEmail && !byEmail.email_verified_at && !db.prepare('SELECT 1 FROM offers WHERE user_id = ? LIMIT 1').get(byEmail.id)) db.prepare('DELETE FROM users WHERE id = ?').run(byEmail.id);
        else if (byEmail) throw new Error('There is already an account with that email. Sign in with your password, then connect Google.');
        const id = db
          .prepare('INSERT INTO users(username, pw_hash, created_at, name, email, email_verified_at, google_sub, first_name, last_name) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(username(email), `nopassword$${randomBytes(16).toString('hex')}`, now, String(c.name || '').slice(0, 60) || email.split('@')[0], email, now, String(c.sub), String(c.given_name || '').slice(0, 40), String(c.family_name || '').slice(0, 40)).lastInsertRowid;
        if (invite) db.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE id = ?').run(id, now, invite.id);
        return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      })();
      if (team) joinTeam(user.id, st.team);
    }
  }
  if (user.disabled) throw new Error('This account has been turned off. Contact the site owner.');
  // a Google-confirmed email confirms an account that hadn't entered its code yet
  if (user.email && !user.email_verified_at && user.email.toLowerCase() === email) db.prepare('UPDATE users SET email_verified_at = ? WHERE id = ?').run(now, user.id);
  if (st.team && teamForInvite(st.team)) joinTeam(user.id, st.team);
  return { token: startSession(user.id, st.device || 'Google sign-in'), next: st.team ? '/teams' : st.next };
}
