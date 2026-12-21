import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { dayKey, dayStartIso, addDays as addDaysKey } from '../time.js';
import { wallClock } from '../leads.js';
import { hm12 } from '../fmt.js';
import { cleanConfig, OFF as PRECALL_OFF, CLASSIC as PRECALL_CLASSIC } from '../precall.js';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new Database(path.join(DATA_DIR, 'closer.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

/**
 * Whose data this request or background job works on. Every signed-in request runs inside
 * asUser(user.id, ...) (hooks.server.js), background jobs loop over users the same way, and Alfred's MCP
 * runs as the owner. Offers belong to one user, and everything else hangs off an offer (or has its own
 * user_id), so the lookups below only ever see the current user's rows. Outside any user (start-up and
 * migrations) nothing is filtered.
 */
export const tenant = new AsyncLocalStorage();
export const currentUser = () => tenant.getStore()?.userId ?? null;
export const asUser = (userId, fn) => tenant.run({ userId: Number(userId) }, fn);
/** SQL condition: the offer id in `col` belongs to the current user ('1' outside a user). */
export function ownOffers(col = 'offer_id') {
  const u = currentUser();
  return u == null ? '1' : `${col} IN (SELECT id FROM offers WHERE user_id = ${Number(u)})`;
}
/** SQL condition: a row with its own user id column belongs to the current user. */
export function ownRows(col = 'user_id') {
  const u = currentUser();
  return u == null ? '1' : `${col} = ${Number(u)}`;
}
/** The first account: the one the server's own .env integrations (Google, Fathom, Tally) belong to. */
export function ownerId() {
  try {
    return db.prepare('SELECT min(id) AS id FROM users').get()?.id ?? null;
  } catch {
    return null; // no users table yet
  }
}
export function isOwner() {
  const u = currentUser();
  return u == null || u === ownerId();
}

db.exec(`
CREATE TABLE IF NOT EXISTS offers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  industry TEXT NOT NULL DEFAULT '',
  price REAL,
  keywords TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT,
  opened_at TEXT
);
CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  title TEXT,
  prospect TEXT,
  email TEXT,
  phone TEXT,
  start TEXT,
  end TEXT,
  join_url TEXT,
  description TEXT,
  kind TEXT,
  status TEXT DEFAULT 'confirmed',
  outcome TEXT DEFAULT 'pending',
  cash REAL DEFAULT 0,
  notes TEXT DEFAULT '',
  fathom_id TEXT,
  fathom_manual_url TEXT,
  source TEXT DEFAULT 'calendar',
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS fathom (
  recording_id TEXT PRIMARY KEY,
  title TEXT,
  meeting_title TEXT,
  url TEXT,
  share_url TEXT,
  meeting_url TEXT,
  start TEXT,
  end TEXT,
  invitees TEXT,
  summary TEXT,
  action_items TEXT
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`);

const DAY_TABLES = {
  sdr_days: `
    offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    no_answer INTEGER NOT NULL DEFAULT 0,
    booked INTEGER NOT NULL DEFAULT 0,
    not_interested INTEGER NOT NULL DEFAULT 0,
    callback INTEGER NOT NULL DEFAULT 0,
    wrong_no INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT,
    PRIMARY KEY (offer_id, date)`,
  close_days: `
    offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    no_show INTEGER NOT NULL DEFAULT 0,
    closed INTEGER NOT NULL DEFAULT 0,
    not_interested INTEGER NOT NULL DEFAULT 0,
    callbacks INTEGER NOT NULL DEFAULT 0,
    unqualified INTEGER NOT NULL DEFAULT 0,
    cash REAL NOT NULL DEFAULT 0,
    updated_at TEXT,
    PRIMARY KEY (offer_id, date)`,
  dm_days: `
    offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    contacted INTEGER NOT NULL DEFAULT 0,
    booked INTEGER NOT NULL DEFAULT 0,
    converted INTEGER NOT NULL DEFAULT 0,
    not_converted INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT,
    PRIMARY KEY (offer_id, date)`,
  month_meta: `
    offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    kind TEXT NOT NULL,
    days_worked INTEGER,
    PRIMARY KEY (offer_id, month, kind)`
};

const DEFAULTS = {
  keywords: 'GamePlan Call, Discovery Call',
  timezone: 'Australia/Brisbane',
  currency: 'AUD'
};

const hasColumn = (table, col) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
const tableExists = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);

// One-off move from the single-offer layout: everything that existed becomes the first offer.
db.transaction(() => {
  let first = db.prepare('SELECT id FROM offers ORDER BY id LIMIT 1').get()?.id;
  if (!first) {
    const kw = db.prepare("SELECT value FROM settings WHERE key = 'keywords'").get()?.value || DEFAULTS.keywords;
    const now = new Date().toISOString();
    first = db
      .prepare('INSERT INTO offers(name, industry, keywords, created_at, opened_at) VALUES(?, ?, ?, ?, ?)')
      .run(process.env.FIRST_OFFER_NAME || 'My offer', process.env.FIRST_OFFER_INDUSTRY || '', kw, now, now).lastInsertRowid;
  }
  for (const [t, cols] of Object.entries(DAY_TABLES)) {
    if (!tableExists(t)) {
      db.exec(`CREATE TABLE ${t} (${cols})`);
    } else if (!hasColumn(t, 'offer_id')) {
      const old = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
      db.exec(`ALTER TABLE ${t} RENAME TO ${t}_old; CREATE TABLE ${t} (${cols});`);
      db.prepare(`INSERT INTO ${t}(offer_id, ${old.join(', ')}) SELECT ?, ${old.join(', ')} FROM ${t}_old`).run(first);
      db.exec(`DROP TABLE ${t}_old`);
    }
  }
  // What you do on each offer. Offers from before this setting keep the two tabs they always had.
  if (!hasColumn('offers', 'roles')) db.exec("ALTER TABLE offers ADD COLUMN roles TEXT NOT NULL DEFAULT 'sdr,closing'");
  // whose offer it is (filled in for the first account by adoptUnowned)
  if (!hasColumn('offers', 'user_id')) db.exec('ALTER TABLE offers ADD COLUMN user_id INTEGER');
  // the services an offer sells, each with its own price ([{ name, price }]); an offer's old single price
  // becomes its first service. offers.price is kept as the lowest price, for anything still reading it.
  if (!hasColumn('offers', 'services')) {
    db.exec("ALTER TABLE offers ADD COLUMN services TEXT NOT NULL DEFAULT '[]'");
    db.exec(`UPDATE offers SET services = json_array(json_object('name', 'Main service', 'price', price)) WHERE price IS NOT NULL`);
  }
  // each offer's pre-call box (null = off), and whether it uses the prospect score. Offers that already
  // have pre-call numbers on a lead keep the missed-calls box they had.
  if (!hasColumn('offers', 'precall')) {
    db.exec('ALTER TABLE offers ADD COLUMN precall TEXT');
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'lead_precall'").get())
      db.prepare('UPDATE offers SET precall = ? WHERE id IN (SELECT l.offer_id FROM lead_precall p JOIN leads l ON l.id = p.lead_id)').run(JSON.stringify(PRECALL_CLASSIC));
  }
  if (!hasColumn('offers', 'score_on')) db.exec('ALTER TABLE offers ADD COLUMN score_on INTEGER NOT NULL DEFAULT 1');
  // an offer that came from an organisation (a team): its organisation's id, so the team can keep it in step
  if (!hasColumn('offers', 'org_team_id')) db.exec('ALTER TABLE offers ADD COLUMN org_team_id INTEGER');
  // the organisation a copy came from after its member left (joining again picks the same copy back up)
  if (!hasColumn('offers', 'org_left')) db.exec('ALTER TABLE offers ADD COLUMN org_left INTEGER');
  // a shared offer: a copy someone added from the owner's share link points at the owner's offer, whose
  // details it follows (see sharedOffers.js)
  if (!hasColumn('offers', 'shared_from')) db.exec('ALTER TABLE offers ADD COLUMN shared_from INTEGER');
  if (!hasColumn('offers', 'share_hash')) db.exec('ALTER TABLE offers ADD COLUMN share_hash TEXT');
  // a public offer shows on your profile with its numbers; private (the default) shows to nobody
  if (!hasColumn('offers', 'is_public')) db.exec('ALTER TABLE offers ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0');
  // when it was archived (for the offer history on your profile)
  if (!hasColumn('offers', 'archived_at')) {
    db.exec('ALTER TABLE offers ADD COLUMN archived_at TEXT');
    db.exec('UPDATE offers SET archived_at = opened_at WHERE archived = 1');
  }
  if (!hasColumn('fathom', 'user_id')) db.exec('ALTER TABLE fathom ADD COLUMN user_id INTEGER');
  if (!hasColumn('calls', 'offer_id')) db.exec('ALTER TABLE calls ADD COLUMN offer_id INTEGER REFERENCES offers(id)');
  // a Zoom meeting Closer Desk made for the booking, and the guest emails on the Google event
  if (!hasColumn('calls', 'meeting_id')) db.exec('ALTER TABLE calls ADD COLUMN meeting_id TEXT');
  if (!hasColumn('calls', 'attendees')) db.exec('ALTER TABLE calls ADD COLUMN attendees TEXT');
  // which Google account's calendar the event lives on ('' = your personal one) and its personal copy
  if (!hasColumn('calls', 'cal_account')) db.exec("ALTER TABLE calls ADD COLUMN cal_account TEXT NOT NULL DEFAULT ''");
  if (!hasColumn('calls', 'copy_id')) db.exec('ALTER TABLE calls ADD COLUMN copy_id TEXT');
  // when to call them back, for a call whose outcome is Callback (date, and an optional HH:MM)
  if (!hasColumn('calls', 'callback_date')) db.exec('ALTER TABLE calls ADD COLUMN callback_date TEXT');
  if (!hasColumn('calls', 'callback_time')) db.exec('ALTER TABLE calls ADD COLUMN callback_time TEXT');
  if (!hasColumn('calls', 'sub_outcome')) db.exec("ALTER TABLE calls ADD COLUMN sub_outcome TEXT NOT NULL DEFAULT ''");
  // who booked the call: 'me' (you set it, e.g. from dialling), 'direct' (they booked in themselves),
  // or '' to let Closer Desk guess (a call matched to a lead you booked, or booked from Closer Desk, is yours)
  if (!hasColumn('calls', 'booked_by')) db.exec("ALTER TABLE calls ADD COLUMN booked_by TEXT NOT NULL DEFAULT ''");
  // on a closed call: which of the offer's services (packages) they bought
  if (!hasColumn('calls', 'service')) db.exec("ALTER TABLE calls ADD COLUMN service TEXT NOT NULL DEFAULT ''");
  db.prepare('UPDATE calls SET offer_id = ? WHERE offer_id IS NULL').run(first);
  db.exec('CREATE INDEX IF NOT EXISTS calls_offer_start ON calls(offer_id, start)');
})();

// Pre-call forms (Tally): the forms Closer Desk reads, each answer someone sent (matched to their
// call), the rules that tag answers as qualified or not, and the browsers that get a notification.
db.exec(`
CREATE TABLE IF NOT EXISTS forms (
  id TEXT PRIMARY KEY,
  offer_id INTEGER REFERENCES offers(id) ON DELETE SET NULL,
  name TEXT NOT NULL DEFAULT '',
  questions TEXT NOT NULL DEFAULT '[]',
  added_at TEXT,
  checked_at TEXT,
  error TEXT
);
CREATE TABLE IF NOT EXISTS form_answers (
  id TEXT PRIMARY KEY,
  form_id TEXT NOT NULL,
  offer_id INTEGER,
  submitted_at TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  answers TEXT NOT NULL DEFAULT '[]',
  call_id TEXT,
  matched_by TEXT NOT NULL DEFAULT '',
  tag TEXT NOT NULL DEFAULT '',
  tag_why TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  notified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS form_answers_call ON form_answers(call_id);
CREATE TABLE IF NOT EXISTS form_rules (
  form_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  question TEXT NOT NULL DEFAULT '',
  answer TEXT NOT NULL,
  tag TEXT NOT NULL,
  PRIMARY KEY (form_id, question_id, answer)
);
CREATE TABLE IF NOT EXISTS call_reviews (
  call_id TEXT PRIMARY KEY,
  scores TEXT NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '{}',
  summary TEXT NOT NULL DEFAULT '',
  wins TEXT NOT NULL DEFAULT '[]',
  fixes TEXT NOT NULL DEFAULT '[]',
  reviewer TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT
);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_id INTEGER,
  device TEXT NOT NULL DEFAULT '',
  created_at TEXT
);`);

// Settings are per user (stored as "u:<id>:<key>"), apart from a few that belong to the server itself.
// (one-off migrations of the whole database are server-wide too, so they never run twice)
// server-wide settings: never moved onto an account (signup.mode used to be, so it reset on every restart)
export const GLOBAL_SETTINGS = new Set(['push.vapidKey', 'dm_leads_moved', 'signup.mode']);
const userKey = (key) => {
  const u = currentUser();
  return u == null || GLOBAL_SETTINGS.has(key) ? key : `u:${u}:${key}`;
};
export function getSettings() {
  const s = { ...DEFAULTS };
  for (const r of db.prepare("SELECT key, value FROM settings WHERE key NOT LIKE 'u:%'").all()) if (GLOBAL_SETTINGS.has(r.key)) s[r.key] = r.value;
  const u = currentUser();
  if (u != null) {
    const pre = `u:${u}:`;
    for (const r of db.prepare('SELECT key, value FROM settings WHERE substr(key, 1, ?) = ?').all(pre.length, pre)) s[r.key.slice(pre.length)] = r.value;
  }
  return s;
}

export function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    userKey(key),
    String(value)
  );
}

/** Give a user everything that belonged to "the one user" before accounts were separate. */
export function adoptUnowned(userId) {
  const u = Number(userId);
  db.transaction(() => {
    db.prepare('UPDATE offers SET user_id = ? WHERE user_id IS NULL').run(u);
    db.prepare('UPDATE fathom SET user_id = ? WHERE user_id IS NULL').run(u);
    // tables other modules add (they may not exist yet on a brand-new database)
    for (const t of ['mail_accounts', 'forms', 'automations', 'push_subs']) {
      try {
        db.prepare(`UPDATE ${t} SET user_id = ? WHERE user_id IS NULL`).run(u);
      } catch {}
    }
    const old = db.prepare("SELECT key, value FROM settings WHERE key NOT LIKE 'u:%'").all().filter((r) => !GLOBAL_SETTINGS.has(r.key));
    for (const r of old) {
      db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO NOTHING').run(`u:${u}:${r.key}`, r.value);
      db.prepare('DELETE FROM settings WHERE key = ?').run(r.key);
    }
  })();
}

// An existing database (it has accounts) gives anything from before separate users to the first account,
// here at start-up before any other module reads settings.
{
  const first = ownerId();
  if (first != null) adoptUnowned(first);
}

/** Run fn as the user who owns this offer (start-up and background work on one offer). */
export function asOwnerOf(offerId, fn) {
  const u = db.prepare('SELECT user_id FROM offers WHERE id = ?').get(Number(offerId))?.user_id;
  return u == null ? fn() : asUser(u, fn);
}

// ---------- offers ----------

export const ROLES = ['dm', 'sdr', 'closing'];
const parseRoles = (v) => {
  const list = Array.isArray(v) ? v : String(v ?? '').split(',');
  return ROLES.filter((r) => list.map((x) => String(x).trim()).includes(r));
};

function parseServices(v) {
  try {
    const list = JSON.parse(v || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
/** A clean list of services: each needs a name; the price is optional (null when not set). */
function cleanServices(list) {
  if (!Array.isArray(list)) throw new Error('Services should be a list');
  const out = [];
  for (const x of list.slice(0, 30)) {
    const name = String(x?.name ?? '').trim().slice(0, 80);
    const raw = x?.price;
    const n = Number(raw);
    const price = raw === '' || raw == null || !Number.isFinite(n) || n < 0 ? null : Math.round(n * 100) / 100;
    if (!name && price == null) continue; // an empty row
    if (!name) throw new Error('Give each service a name');
    out.push({ name, price });
  }
  return out;
}

const shapeOffer = (r) =>
  r && {
    id: r.id,
    name: r.name,
    industry: r.industry,
    price: r.price,
    services: parseServices(r.services),
    precall: (() => {
      try {
        return r.precall ? cleanConfig(JSON.parse(r.precall)) : { ...PRECALL_OFF };
      } catch {
        return { ...PRECALL_OFF };
      }
    })(),
    scoreOn: r.score_on !== 0,
    orgTeamId: r.org_team_id ?? null,
    sharedFrom: r.shared_from ?? null,
    keywords: r.keywords,
    notes: r.notes,
    roles: parseRoles(r.roles),
    archived: !!r.archived,
    archivedAt: r.archived_at || null,
    isPublic: !!r.is_public,
    createdAt: r.created_at,
    openedAt: r.opened_at
  };

export function listOffers({ includeArchived = true } = {}) {
  return db
    .prepare(`SELECT * FROM offers WHERE ${ownOffers('id')} ${includeArchived ? '' : 'AND archived = 0'} ORDER BY archived, opened_at DESC, id`)
    .all()
    .map((r) => ({
      ...shapeOffer(r),
      org: r.org_team_id ? orgOf(r.id) : null,
      shared: r.shared_from ? sharedOf(r.id) : null,
      // your own offer that others use: how many copies, and whether its share link is on
      sharing: r.shared_from ? null : { copies: db.prepare('SELECT count(*) n FROM offers WHERE shared_from = ?').get(r.id).n, link: !!r.share_hash }
    }));
}
export const getOffer = (id) => shapeOffer(db.prepare(`SELECT * FROM offers WHERE id = ? AND ${ownOffers('id')}`).get(Number(id)));
/** Whether the current user owns this offer (true outside a user). */
export const ownsOffer = (id) => id != null && !!getOffer(id);

const cleanKeywords = (k) =>
  String(k ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(', ');

function offerFields(o) {
  const out = {};
  if ('name' in o) out.name = String(o.name ?? '').trim().slice(0, 80);
  if ('industry' in o) out.industry = String(o.industry ?? '').trim().slice(0, 80);
  if ('price' in o) {
    const n = Number(o.price);
    out.price = o.price === '' || o.price == null || !Number.isFinite(n) || n < 0 ? null : Math.round(n * 100) / 100;
  }
  if ('services' in o) {
    const list = cleanServices(o.services);
    out.services = JSON.stringify(list);
    const prices = list.map((x) => x.price).filter((x) => x != null);
    out.price = prices.length ? Math.min(...prices) : null;
  }
  if ('precall' in o) out.precall = JSON.stringify(cleanConfig(o.precall));
  if ('scoreOn' in o) out.score_on = o.scoreOn ? 1 : 0;
  if ('keywords' in o) out.keywords = cleanKeywords(o.keywords);
  if ('notes' in o) out.notes = String(o.notes ?? '').slice(0, 4000);
  if ('archived' in o) out.archived = o.archived ? 1 : 0;
  if ('isPublic' in o) out.is_public = o.isPublic ? 1 : 0;
  if ('roles' in o) {
    const roles = parseRoles(o.roles);
    if (!roles.length) throw new Error('Pick at least one role for the offer');
    out.roles = roles.join(',');
  }
  return out;
}

export function createOffer(o) {
  const f = { name: '', industry: '', price: null, services: '[]', keywords: '', notes: '', roles: 'sdr,closing', ...offerFields(o) };
  if (!f.name) throw new Error('Give the offer a name');
  const now = new Date().toISOString();
  const id = db
    .prepare(
      'INSERT INTO offers(name, industry, price, services, keywords, notes, roles, created_at, opened_at, user_id) VALUES(@name, @industry, @price, @services, @keywords, @notes, @roles, @now, @now, @user)'
    )
    .run({ ...f, now, user: currentUser() }).lastInsertRowid;
  // the pre-call box and score switch, when the new offer sets them
  const more = ['precall', 'score_on'].filter((k) => k in f);
  if (more.length) db.prepare(`UPDATE offers SET ${more.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...Object.fromEntries(more.map((k) => [k, f[k]])), id });
  return getOffer(id);
}

// What an organisation sets on its offer; each member still picks their own roles and can archive it.
export const ORG_FIELDS = ['name', 'industry', 'price', 'services', 'keywords', 'notes', 'precall', 'score_on'];

/** The organisation an offer belongs to, whether you may change its parts, and its name. */
export function orgOf(offerId) {
  const o = db.prepare('SELECT org_team_id FROM offers WHERE id = ?').get(Number(offerId));
  if (!o?.org_team_id) return null;
  const t = db.prepare('SELECT id, name FROM teams WHERE id = ?').get(o.org_team_id);
  if (!t) return null;
  const role = db.prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?').get(t.id, Number(currentUser()))?.role;
  return { id: t.id, name: t.name, canEdit: role === 'owner' || role === 'admin' };
}
/** A copy added from someone's share link: whose offer it follows (they set its details). */
export function sharedOf(offerId) {
  const o = db.prepare('SELECT shared_from FROM offers WHERE id = ?').get(Number(offerId));
  if (!o?.shared_from) return null;
  const src = db.prepare('SELECT o.id, o.user_id, u.username FROM offers o JOIN users u ON u.id = o.user_id WHERE o.id = ?').get(o.shared_from);
  return src ? { sourceId: src.id, ownerId: src.user_id, name: `@${src.username}`, canEdit: false } : null;
}
/** The copies people made of a shared offer: [{ id, user_id }]. */
export const sharedCopies = (sourceId) => db.prepare('SELECT id, user_id FROM offers WHERE shared_from = ?').all(Number(sourceId));
/** The other members' copies of an organisation's offer: [{ id, user_id }]. */
export const orgCopies = (teamId, exceptOfferId) =>
  db.prepare('SELECT id, user_id FROM offers WHERE org_team_id = ? AND id != ?').all(Number(teamId), Number(exceptOfferId));

export function updateOffer(id, patch) {
  const f = offerFields(patch);
  if ('name' in f && !f.name) throw new Error('Give the offer a name');
  const keys = Object.keys(f);
  const cur = getOffer(id);
  if (!cur) throw new Error('Offer not found');
  // an organisation's offer: only its owner or admins change what the organisation sets
  const org = orgOf(id);
  const orgKeys = keys.filter((k) => ORG_FIELDS.includes(k) && String(f[k] ?? '') !== String(db.prepare(`SELECT ${k} AS v FROM offers WHERE id = ?`).get(Number(id))?.v ?? ''));
  if (org && orgKeys.length && !org.canEdit) throw new Error(`${org.name} sets this offer's details. Ask its owner or an admin to change them.`);
  // a shared offer's copy: the person who shared it sets the details
  const shared = sharedOf(id);
  if (shared && orgKeys.length) throw new Error(`${shared.name} shared this offer and sets its details. Ask them to change them.`);
  db.transaction(() => {
    if (keys.length) db.prepare(`UPDATE offers SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...f, id: Number(id) });
    // the date it was archived (kept while it stays archived; cleared when it comes back)
    if ('archived' in f) db.prepare('UPDATE offers SET archived_at = CASE WHEN archived = 1 THEN COALESCE(archived_at, ?) ELSE NULL END WHERE id = ?').run(new Date().toISOString(), Number(id));
    // the organisation's changes reach every member's copy, and the template new members get
    if (org && orgKeys.length) {
      const set = db.prepare(`UPDATE offers SET ${orgKeys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`);
      for (const c of orgCopies(org.id, id)) set.run({ ...Object.fromEntries(orgKeys.map((k) => [k, f[k]])), id: c.id });
      const row = db.prepare(`SELECT ${ORG_FIELDS.join(', ')} FROM offers WHERE id = ?`).get(Number(id));
      const prev = JSON.parse(db.prepare('SELECT offer_template FROM teams WHERE id = ?').get(org.id)?.offer_template || '{}');
      db.prepare('UPDATE teams SET offer_template = ? WHERE id = ?').run(JSON.stringify({ ...prev, ...row }), org.id);
    }
    // a shared offer's owner changing it: every copy follows
    if (orgKeys.length) {
      const copies = sharedCopies(id);
      if (copies.length) {
        const set = db.prepare(`UPDATE offers SET ${orgKeys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`);
        for (const c of copies) set.run({ ...Object.fromEntries(orgKeys.map((k) => [k, f[k]])), id: c.id });
      }
    }
  })();
  return getOffer(id);
}

// The offer the app opens on: this browser's pick if it still exists, else the one opened most recently anywhere.
export function resolveOffer(preferredId) {
  const pick = preferredId ? getOffer(preferredId) : null;
  if (pick && !pick.archived) return pick;
  return shapeOffer(db.prepare(`SELECT * FROM offers WHERE ${ownOffers('id')} ORDER BY archived, opened_at DESC, id LIMIT 1`).get());
}
export function openOffer(id) {
  if (!getOffer(id)) return null;
  db.prepare('UPDATE offers SET opened_at = ? WHERE id = ?').run(new Date().toISOString(), Number(id));
  return getOffer(id);
}

// ---------- day tallies (per offer) ----------

const SDR_FIELDS = ['no_answer', 'booked', 'not_interested', 'callback', 'wrong_no'];
const DM_FIELDS = ['contacted', 'booked', 'converted', 'not_converted'];
const CLOSE_FIELDS = ['no_show', 'closed', 'not_interested', 'callbacks', 'unqualified', 'cash'];

function upsert(table, fields, offerId, date, values) {
  const clean = {};
  for (const f of fields) {
    const n = Number(values[f] ?? 0);
    clean[f] = Number.isFinite(n) && n >= 0 ? (f === 'cash' ? Math.round(n * 100) / 100 : Math.round(n)) : 0;
  }
  const empty = fields.every((f) => clean[f] === 0);
  if (empty) {
    db.prepare(`DELETE FROM ${table} WHERE offer_id = ? AND date = ?`).run(offerId, date);
    return null;
  }
  const cols = fields.join(', ');
  const params = fields.map((f) => '@' + f).join(', ');
  const updates = fields.map((f) => `${f} = excluded.${f}`).join(', ');
  db.prepare(
    `INSERT INTO ${table}(offer_id, date, ${cols}, updated_at) VALUES(@offer_id, @date, ${params}, @now)
     ON CONFLICT(offer_id, date) DO UPDATE SET ${updates}, updated_at = excluded.updated_at`
  ).run({ ...clean, offer_id: offerId, date, now: new Date().toISOString() });
  return { date, ...clean };
}

export const upsertSdr = (offerId, date, v) => upsert('sdr_days', SDR_FIELDS, offerId, date, v);
export const upsertClose = (offerId, date, v) => upsert('close_days', CLOSE_FIELDS, offerId, date, v);
export const upsertDm = (offerId, date, v) => upsert('dm_days', DM_FIELDS, offerId, date, v);

// offerId null = every offer (used by the Overall page)
const offerWhere = (offerId) => (offerId == null ? `${ownOffers()} AND ` : 'offer_id = @offerId AND ');

export function sdrRange(offerId, from, to) {
  return db
    .prepare(`SELECT * FROM sdr_days WHERE ${offerWhere(offerId)}date >= @from AND date <= @to ORDER BY date`)
    .all({ offerId, from, to });
}
export function closeRange(offerId, from, to) {
  return db
    .prepare(`SELECT * FROM close_days WHERE ${offerWhere(offerId)}date >= @from AND date <= @to ORDER BY date`)
    .all({ offerId, from, to });
}
export function dmRange(offerId, from, to) {
  return db
    .prepare(`SELECT * FROM dm_days WHERE ${offerWhere(offerId)}date >= @from AND date <= @to ORDER BY date`)
    .all({ offerId, from, to });
}
export function dmDay(offerId, date) {
  return db.prepare('SELECT * FROM dm_days WHERE offer_id = ? AND date = ?').get(offerId, date) ?? null;
}
export function sdrDay(offerId, date) {
  return db.prepare('SELECT * FROM sdr_days WHERE offer_id = ? AND date = ?').get(offerId, date) ?? null;
}

export function monthMeta(offerId, month) {
  const rows = db.prepare('SELECT kind, days_worked FROM month_meta WHERE offer_id = ? AND month = ?').all(offerId, month);
  const m = { sdr: null, close: null, dm: null };
  for (const r of rows) m[r.kind] = r.days_worked;
  return m;
}
export function allMonthMeta() {
  return db.prepare('SELECT offer_id, month, kind, days_worked FROM month_meta').all();
}
export function setMonthMeta(offerId, month, kind, days) {
  if (days === null || days === '' || days === undefined) {
    db.prepare('DELETE FROM month_meta WHERE offer_id = ? AND month = ? AND kind = ?').run(offerId, month, kind);
  } else {
    db.prepare(
      'INSERT INTO month_meta(offer_id, month, kind, days_worked) VALUES(?, ?, ?, ?) ON CONFLICT(offer_id, month, kind) DO UPDATE SET days_worked = excluded.days_worked'
    ).run(offerId, month, kind, Math.max(0, Math.round(Number(days))));
  }
}

const CALL_SELECT = `
  SELECT c.*, f.title AS f_title, f.url AS f_url, f.share_url AS f_share_url, f.summary AS f_summary,
         f.action_items AS f_action_items, f.start AS f_start,
         (SELECT l.id FROM leads l WHERE l.call_id = c.id LIMIT 1) AS lead_id,
         (SELECT l.id FROM leads l WHERE l.call_id = c.id AND l.source != 'booking' LIMIT 1) AS lead_sdr,
         (SELECT count(*) FROM call_files cf WHERE cf.call_id = c.id) AS file_count,
         (SELECT json_object('id', fa.id, 'submittedAt', fa.submitted_at, 'tag', fa.tag, 'tagWhy', fa.tag_why, 'status', fa.status, 'matchedBy', fa.matched_by, 'answers', json(fa.answers))
            FROM form_answers fa WHERE fa.call_id = c.id ORDER BY fa.submitted_at DESC LIMIT 1) AS form_j,
         (SELECT json_object('scores', json(cr.scores), 'notes', json(cr.notes), 'summary', cr.summary, 'wins', json(cr.wins), 'fixes', json(cr.fixes), 'reviewer', cr.reviewer, 'reviewedAt', cr.reviewed_at)
            FROM call_reviews cr WHERE cr.call_id = c.id) AS review_j
  FROM calls c LEFT JOIN fathom f ON f.recording_id = c.fathom_id`;

export function callsRange(offerId, fromIso, toIso) {
  return db
    .prepare(
      `${CALL_SELECT} WHERE ${offerId == null ? '' : 'c.offer_id = @offerId AND '}${ownOffers('c.offer_id')} AND c.start >= @fromIso AND c.start < @toIso AND c.status != 'cancelled' ORDER BY c.start`
    )
    .all({ offerId, fromIso, toIso })
    .map(shapeCall);
}
export function getCall(id) {
  const r = db.prepare(`${CALL_SELECT} WHERE c.id = ? AND ${ownOffers('c.offer_id')}`).get(id);
  return r ? shapeCall(r) : null;
}

/** Every call with the same person (same email, phone or name) on your offers, oldest first. */
export function relatedCalls(call) {
  const email = String(call.email || '').trim().toLowerCase();
  const phone = String(call.phone || '').replace(/\D/g, '').slice(-9);
  const name = String(call.prospect || '').trim().toLowerCase();
  const digits = (p) => String(p || '').replace(/\D/g, '').slice(-9);
  return db
    .prepare(
      `SELECT c.id, c.prospect, c.email, c.phone, c.start, c.end, c.kind, c.outcome, c.sub_outcome,
              (SELECT count(*) FROM call_files cf WHERE cf.call_id = c.id) AS files
         FROM calls c WHERE ${ownOffers('c.offer_id')} AND c.status != 'cancelled' ORDER BY c.start`
    )
    .all()
    .filter(
      (r) =>
        r.id === call.id ||
        (email && String(r.email || '').trim().toLowerCase() === email) ||
        (name && String(r.prospect || '').trim().toLowerCase() === name) ||
        (phone.length >= 8 && digits(r.phone) === phone)
    )
    .map((r) => ({ id: r.id, prospect: r.prospect, start: r.start, end: r.end, kind: r.kind, outcome: r.outcome, subOutcome: r.sub_outcome || '', files: r.files }));
}

function shapeCall(r) {
  const fathom = r.fathom_id
    ? {
        id: r.fathom_id,
        title: r.f_title,
        url: r.f_url,
        shareUrl: r.f_share_url,
        summary: r.f_summary,
        actionItems: r.f_action_items ? JSON.parse(r.f_action_items) : []
      }
    : r.fathom_manual_url
      ? { id: null, title: null, url: r.fathom_manual_url, shareUrl: null, summary: null, actionItems: [] }
      : null;
  return {
    id: r.id,
    title: r.title,
    prospect: r.prospect,
    email: r.email,
    phone: r.phone,
    start: r.start,
    end: r.end,
    joinUrl: r.join_url,
    guests: (() => {
      try {
        return JSON.parse(r.attendees || '[]');
      } catch {
        return [];
      }
    })(),
    description: r.description,
    kind: r.kind,
    outcome: r.outcome,
    cash: r.cash,
    notes: r.notes,
    source: r.source,
    offerId: r.offer_id,
    leadId: r.lead_id,
    files: r.file_count || 0,
    callbackDate: r.callback_date || null,
    callbackTime: r.callback_time || null,
    subOutcome: r.sub_outcome || '',
    service: r.service || '',
    callType: r.call_type === 'sdr' ? 'sdr' : 'closing',
    bookedBy: r.booked_by || (r.lead_sdr || r.meeting_id ? 'me' : 'direct'),
    bookedByGuess: !r.booked_by,
    form: (() => {
      try {
        return r.form_j ? JSON.parse(r.form_j) : null;
      } catch {
        return null;
      }
    })(),
    review: (() => {
      try {
        return r.review_j ? JSON.parse(r.review_j) : null;
      } catch {
        return null;
      }
    })(),
    fathom
  };
}

export const BOOKED_BY = ['', 'me', 'direct'];
export const OUTCOMES = ['pending', 'no_show', 'closed', 'not_interested', 'callback', 'unqualified'];

export function updateCall(id, patch) {
  if (!getCall(id)) throw new Error('Call not found');
  const allowed = { outcome: 'outcome', cash: 'cash', notes: 'notes', fathomManualUrl: 'fathom_manual_url', fathomId: 'fathom_id', offerId: 'offer_id' };
  const sets = [];
  const vals = {};
  for (const [k, col] of Object.entries(allowed)) {
    if (!(k in patch)) continue;
    let v = patch[k];
    if (k === 'outcome' && !OUTCOMES.includes(v)) continue;
    if (k === 'cash') v = Math.round(Math.max(0, Number(v) || 0) * 100) / 100;
    if (k === 'fathomManualUrl' || k === 'fathomId') v = v ? String(v).trim() : null;
    if (k === 'offerId' && !getOffer(v)) continue;
    if (k === 'fathomId' && v && !db.prepare(`SELECT 1 FROM fathom WHERE recording_id = ? AND ${ownRows()}`).get(v)) continue;
    if (k === 'offerId') v = Number(v);
    sets.push(`${col} = @${col}`);
    vals[col] = v;
  }
  // a Callback needs the date to call them back (and maybe a time); any other outcome clears it
  const before = 'outcome' in vals || 'callbackDate' in patch ? db.prepare('SELECT outcome, callback_date, callback_time FROM calls WHERE id = ?').get(id) : null;
  const outcomeNow = 'outcome' in vals ? vals.outcome : before?.outcome;
  if (before && outcomeNow === 'callback' && ('outcome' in vals || 'callbackDate' in patch)) {
    const date = 'callbackDate' in patch ? patch.callbackDate : before.callback_date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new Error('Pick the date to call them back');
    sets.push('callback_date = @callback_date', 'callback_time = @callback_time');
    vals.callback_date = date;
    vals.callback_time = 'callbackDate' in patch ? cleanTime(patch.callbackTime) : before.callback_time;
  } else if (before && 'outcome' in vals && outcomeNow !== 'callback') {
    sets.push('callback_date = NULL', 'callback_time = NULL');
  }
  // every outcome needs its sub-outcome (why): "Not interested, too expensive"
  if ('outcome' in vals || 'subOutcome' in patch) {
    const was = db.prepare('SELECT outcome, sub_outcome FROM calls WHERE id = ?').get(id);
    const out = 'outcome' in vals ? vals.outcome : was?.outcome;
    const sub = 'subOutcome' in patch ? cleanReason(patch.subOutcome) : out === was?.outcome ? was?.sub_outcome || '' : '';
    if (out && out !== 'pending' && !sub) throw new Error('Pick why (the sub-outcome) first');
    sets.push('sub_outcome = @sub_outcome');
    vals.sub_outcome = out === 'pending' ? '' : sub;
  }
  // the package sold (only kept on a closed call)
  if ('service' in patch || 'outcome' in vals) {
    const out = 'outcome' in vals ? vals.outcome : db.prepare('SELECT outcome FROM calls WHERE id = ?').get(id)?.outcome;
    if (out !== 'closed') {
      sets.push("service = ''");
    } else if ('service' in patch) {
      sets.push('service = @service');
      vals.service = String(patch.service ?? '').trim().slice(0, 80);
    }
  }
  // who booked it ('' goes back to Closer Desk's guess)
  if ('bookedBy' in patch) {
    if (!BOOKED_BY.includes(patch.bookedBy ?? '')) throw new Error('Booked by must be me or direct');
    sets.push('booked_by = @booked_by');
    vals.booked_by = patch.bookedBy ?? '';
  }
  if (!sets.length) return getCall(id);
  db.prepare(`UPDATE calls SET ${sets.join(', ')}, updated_at = @now WHERE id = @id`).run({
    ...vals,
    now: new Date().toISOString(),
    id
  });
  const after = getCall(id);
  if (after?.leadId && vals.callback_date && (vals.callback_date !== before?.callback_date || vals.callback_time !== before?.callback_time || before?.outcome !== 'callback'))
    logActivity(after.leadId, 'call', `Call back after the ${after.kind || 'call'}: ${niceDay(vals.callback_date)}${vals.callback_time ? `, ${hm12(vals.callback_time)}` : ''}`);
  return after;
}

export function createManualCall(offerId, c) {
  const id = 'manual-' + Date.now().toString(36);
  db.prepare(
    `INSERT INTO calls(id, offer_id, title, prospect, email, phone, start, end, kind, source, updated_at)
     VALUES(@id, @offerId, @title, @prospect, @email, @phone, @start, @end, @kind, 'manual', @now)`
  ).run({
    id,
    offerId,
    title: c.title || `${c.prospect} call`,
    prospect: c.prospect || '',
    email: c.email || null,
    phone: c.phone || null,
    start: c.start,
    end: c.end || c.start,
    kind: c.kind || 'Call',
    now: new Date().toISOString()
  });
  return getCall(id);
}

/**
 * The Closing numbers for one day, worked out from that day's calls: each logged outcome counts in its
 * column and the cash adds up. Runs whenever a call's outcome, cash or offer changes, so the Closing
 * stats keep themselves up to date (there's no day-by-day table to type into any more).
 */
export function closeDayFromCalls(offerId, date) {
  if (!offerId || !date) return null;
  const tz = getSettings().timezone;
  // days before this switched on keep the numbers you typed in from your sheet
  let from = getSettings().close_auto_from;
  if (!from) setSetting('close_auto_from', (from = dayKey(Date.now(), tz)));
  if (date < from) return null;
  const v = Object.fromEntries(CLOSE_FIELDS.map((k) => [k, 0]));
  const rows = db
    .prepare("SELECT outcome, cash FROM calls WHERE offer_id = ? AND start >= ? AND start < ? AND status != 'cancelled'")
    .all(offerId, dayStartIso(date, tz), dayStartIso(addDaysKey(date, 1), tz));
  for (const r of rows) {
    const col = { no_show: 'no_show', closed: 'closed', not_interested: 'not_interested', callback: 'callbacks', unqualified: 'unqualified' }[r.outcome];
    if (col) v[col]++;
    v.cash += Number(r.cash) || 0;
  }
  return upsertClose(offerId, date, v);
}


export function deleteManualCall(id) {
  db.prepare(`DELETE FROM calls WHERE id = ? AND source = 'manual' AND ${ownOffers()}`).run(id);
}

export function unlinkedRecordings(limit = 40) {
  return db
    .prepare(
      `SELECT recording_id AS id, title, url, start FROM fathom
       WHERE recording_id NOT IN (SELECT fathom_id FROM calls WHERE fathom_id IS NOT NULL) AND ${ownRows()}
       ORDER BY start DESC LIMIT ?`
    )
    .all(limit);
}

// ---------- DM leads ----------
// Each lead is one person who messaged in, saved by IG handle or name. Moving a lead along
// (booked, converted, not converted) also bumps the matching day tally, on the day it happened,
// so the daily numbers and the lead list never disagree.

db.exec(`
CREATE TABLE IF NOT EXISTS dm_leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  handle TEXT NOT NULL,
  contacted_on TEXT NOT NULL,
  booked_on TEXT,
  outcome TEXT,
  outcome_on TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS dm_leads_offer ON dm_leads(offer_id, contacted_on);
`);

export const LEAD_STATUSES = ['contacted', 'booked', 'converted', 'not_converted'];

function bumpDm(offerId, date, key, delta) {
  const cur = dmDay(offerId, date) || { contacted: 0, booked: 0, converted: 0, not_converted: 0 };
  cur[key] = Math.max(0, (cur[key] || 0) + delta);
  upsertDm(offerId, date, cur);
}

// DM Setting's lead list and tap pad now work on the CRM: each DM lead is a row in `leads` (the IG
// handle or name is its contact) and each step is a counted DM entry in its history. These keep the
// shape the DM pad and list always used. (The old dm_leads rows were copied in once and are kept, unused.)

function dmEntries(leadId) {
  return db.prepare("SELECT * FROM lead_dials WHERE lead_id = ? AND channel = 'dm' AND counted = 1 ORDER BY at, id").all(leadId);
}

function shapeDmLead(r) {
  if (!r) return null;
  const e = dmEntries(r.id);
  const first = (k) => e.find((d) => d.outcome === k)?.date || null;
  const end = e.filter((d) => d.outcome === 'converted' || d.outcome === 'not_converted').at(-1) || null;
  const bookedOn = e.filter((d) => d.outcome === 'booked').at(-1)?.date || null;
  return {
    id: r.id,
    handle: r.contact || r.business || r.phone,
    contactedOn: first('contacted') || r.created_at.slice(0, 10),
    bookedOn,
    outcome: end?.outcome || null,
    outcomeOn: end?.date || null,
    status: end?.outcome || (bookedOn ? 'booked' : 'contacted'),
    notes: r.notes,
    updatedAt: r.updated_at
  };
}

export function getLead(offerId, id) {
  return shapeDmLead(db.prepare('SELECT * FROM leads WHERE id = ? AND offer_id = ?').get(Number(id), offerId));
}

export function dmLeads(offerId, { open = false, limit = 1000 } = {}) {
  const list = db.prepare('SELECT * FROM leads WHERE offer_id = ? ORDER BY updated_at DESC, id DESC').all(offerId).map(shapeDmLead);
  return (open ? list.filter((l) => !l.outcome) : list).slice(0, limit);
}

function addDmStep(offerId, leadId, outcome, date) {
  const at = dayKey(Date.now(), getSettings().timezone) === date ? new Date().toISOString() : atFrom(date, '12:00');
  db.prepare("INSERT INTO lead_dials(lead_id, offer_id, date, outcome, channel, counted, at) VALUES(?, ?, ?, ?, 'dm', 1, ?)").run(leadId, offerId, date, outcome, at);
  bumpDm(offerId, date, outcome, 1);
}
function dropDmSteps(offerId, leadId, outcomes) {
  for (const d of dmEntries(leadId).filter((d) => outcomes.includes(d.outcome))) {
    bumpDm(offerId, d.date, d.outcome, -1);
    db.prepare('DELETE FROM lead_dials WHERE id = ?').run(d.id);
  }
}

export function createLead(offerId, handle, date) {
  const h = String(handle || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (!h) throw new Error('Add their IG handle or name');
  return db.transaction(() => {
    const id = insertLead(offerId, { contact: h });
    logActivity(id, 'created', 'Lead added');
    addDmStep(offerId, id, 'contacted', date);
    return getLead(offerId, id);
  })();
}

/** Move a lead to a status. `today` is the day the change counts on. */
export function setLeadStatus(offerId, id, status, today) {
  if (!LEAD_STATUSES.includes(status)) throw new Error('Unknown status');
  return db.transaction(() => {
    const cur = getLead(offerId, id);
    if (!cur) return null;
    // take back what no longer applies
    if (cur.outcome && cur.outcome !== status) dropDmSteps(offerId, cur.id, ['converted', 'not_converted']);
    if (status === 'contacted' && cur.bookedOn) dropDmSteps(offerId, cur.id, ['booked']);
    // add what's new
    if (status === 'booked' && !cur.bookedOn) addDmStep(offerId, cur.id, 'booked', today);
    if ((status === 'converted' || status === 'not_converted') && cur.outcome !== status) addDmStep(offerId, cur.id, status, today);
    db.prepare('UPDATE leads SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), cur.id);
    return getLead(offerId, cur.id);
  })();
}

export function updateLead(offerId, id, patch) {
  const p = {};
  if ('handle' in patch) {
    const h = String(patch.handle || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!h) throw new Error('Add their IG handle or name');
    p.contact = h;
  }
  if ('notes' in patch) p.notes = patch.notes;
  if (Object.keys(p).length) updateColdLead(offerId, id, p);
  return getLead(offerId, id);
}

/** Remove a lead and take back everything it added to the day tallies. */
export const deleteLead = (offerId, id) => deleteColdLead(offerId, id);

/** One-off: copy the old DM Setting leads into the CRM, with their steps already in the DM numbers. */
function moveDmLeads() {
  if (getSettings().dm_leads_moved) return;
  db.transaction(() => {
    const add = db.prepare("INSERT INTO lead_dials(lead_id, offer_id, date, outcome, channel, counted, label, at) VALUES(?, ?, ?, ?, 'dm', 1, '', ?)");
    for (const r of db.prepare('SELECT * FROM dm_leads ORDER BY id').all()) {
      const id = insertLead(r.offer_id, { contact: r.handle, notes: r.notes || '' });
      add.run(id, r.offer_id, r.contacted_on, 'contacted', atFrom(r.contacted_on, '12:00'));
      if (r.booked_on) add.run(id, r.offer_id, r.booked_on, 'booked', atFrom(r.booked_on, '12:01'));
      if (r.outcome) add.run(id, r.offer_id, r.outcome_on, r.outcome, atFrom(r.outcome_on, '12:02'));
      db.prepare('UPDATE leads SET created_at = ?, updated_at = ? WHERE id = ?').run(r.created_at, r.updated_at, id);
    }
    setSetting('dm_leads_moved', new Date().toISOString());
  })();
}
export { moveDmLeads };

// ---------- Cold-call leads ----------
// One row per business on the call list, scoped to an offer. Every dial logged against a lead is a
// row in lead_dials and adds 1 to that day's SDR tally (same per-dial counting as the sheet), so
// undoing a dial or deleting a lead takes it back off. Call 1/2/3 history that came in on an import
// is kept on the lead for reference but never counted: those dials were already tallied by hand.

db.exec(`
CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  business TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  phone_key TEXT,
  email TEXT NOT NULL DEFAULT '',
  suburb TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  score REAL,
  follow_up TEXT,
  notes TEXT NOT NULL DEFAULT '',
  extra TEXT NOT NULL DEFAULT '[]',
  call_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS leads_offer ON leads(offer_id);
CREATE INDEX IF NOT EXISTS leads_phone ON leads(phone_key);
CREATE TABLE IF NOT EXISTS lead_dials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  offer_id INTEGER NOT NULL,
  date TEXT,
  outcome TEXT,
  label TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  counted INTEGER NOT NULL DEFAULT 1,
  prev_follow_up TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS lead_dials_lead ON lead_dials(lead_id);
`);
if (!hasColumn('lead_dials', 'prev_follow_up')) db.exec('ALTER TABLE lead_dials ADD COLUMN prev_follow_up TEXT');
// how the contact happened: everything before this column existed was a phone call
if (!hasColumn('lead_dials', 'channel')) db.exec("ALTER TABLE lead_dials ADD COLUMN channel TEXT NOT NULL DEFAULT 'call'");
// what kind of call it was: 'sdr' (dialling, the default for calls in a lead's history) or 'closing'
// (scored against your closer flow); calendar calls are closing calls unless you say otherwise
if (!hasColumn('lead_dials', 'call_type')) db.exec("ALTER TABLE lead_dials ADD COLUMN call_type TEXT NOT NULL DEFAULT 'sdr'");

// tasks you set yourself, on a lead or on their own (tasks.js): reminded at a time, or when your next admin block starts
db.exec(`CREATE TABLE IF NOT EXISTS lead_tasks (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  offer_id INTEGER,
  lead_id INTEGER,
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL,
  due_time TEXT,
  at_kind TEXT NOT NULL DEFAULT 'admin',
  notified_at TEXT,
  done_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS lead_tasks_open ON lead_tasks(user_id, done_at, notified_at);
CREATE INDEX IF NOT EXISTS lead_tasks_lead ON lead_tasks(lead_id);
CREATE TABLE IF NOT EXISTS callback_done (
  user_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);`);

// email templates you start an email from (files attached to one are call_files under 'tpl:<id>')
db.exec(`CREATE TABLE IF NOT EXISTS email_templates (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  offer_id INTEGER,
  name TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`);
if (!hasColumn('calls', 'call_type')) db.exec("ALTER TABLE calls ADD COLUMN call_type TEXT NOT NULL DEFAULT 'closing'");
// emails keep a subject line (the note is the body), and an id from the mail system so importing
// the same message twice doesn't add it twice
if (!hasColumn('lead_dials', 'subject')) db.exec("ALTER TABLE lead_dials ADD COLUMN subject TEXT NOT NULL DEFAULT ''");
if (!hasColumn('lead_dials', 'ext_id')) db.exec('ALTER TABLE lead_dials ADD COLUMN ext_id TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS lead_dials_ext ON lead_dials(lead_id, ext_id) WHERE ext_id IS NOT NULL');
// contact consent: the channels a lead has asked not to be contacted on (call, sms, email)
// a second, more specific disposition: "Not interested" + "Too expensive", "Wrong number" + "Disconnected"
if (!hasColumn('lead_dials', 'reason')) db.exec("ALTER TABLE lead_dials ADD COLUMN reason TEXT NOT NULL DEFAULT ''");
if (!hasColumn('leads', 'dnc')) db.exec("ALTER TABLE leads ADD COLUMN dnc TEXT NOT NULL DEFAULT ''");
if (!hasColumn('leads', 'dnc_note')) db.exec("ALTER TABLE leads ADD COLUMN dnc_note TEXT NOT NULL DEFAULT ''");
if (!hasColumn('leads', 'dnc_at')) db.exec('ALTER TABLE leads ADD COLUMN dnc_at TEXT');
// a callback's time of day (HH:MM, optional) and the calendar event that stands for it
if (!hasColumn('lead_dials', 'cb_time')) db.exec('ALTER TABLE lead_dials ADD COLUMN cb_time TEXT');
// the calendar event Closer Desk made when you pressed Booked (so undo can take it back off)
if (!hasColumn('lead_dials', 'event_id')) db.exec('ALTER TABLE lead_dials ADD COLUMN event_id TEXT');
// the prospect-score criteria ticked on a lead (JSON list of labels; null = not scored yet), and the
// sheet's "Why This Score" text they were read from, so a re-import with a new reason re-reads them
if (!hasColumn('leads', 'score_ticks')) db.exec('ALTER TABLE leads ADD COLUMN score_ticks TEXT');
if (!hasColumn('leads', 'score_src')) db.exec('ALTER TABLE leads ADD COLUMN score_src TEXT');
db.exec(`CREATE TABLE IF NOT EXISTS lead_cal (
  lead_id INTEGER PRIMARY KEY,
  offer_id INTEGER NOT NULL,
  event_id TEXT NOT NULL,
  day TEXT NOT NULL,
  sig TEXT NOT NULL
)`);

// ---------- activity: every change to a lead that isn't a contact (edits, PDFs, emails, bookings) ----------
// Kept apart from lead_dials so it never touches the numbers, stages or "last contact".
// recordings (or any file) you attached to a call; the files live in DATA_DIR/call-files
db.exec(`CREATE TABLE IF NOT EXISTS call_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  call_id TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  file TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS call_files_call ON call_files(call_id);`);
// a recording's transcript: status '' (none), queued, working, done or error; segments = [{ start, end, text }]
if (!hasColumn('call_files', 'tr_status')) db.exec("ALTER TABLE call_files ADD COLUMN tr_status TEXT NOT NULL DEFAULT ''");
if (!hasColumn('call_files', 'tr_text')) db.exec('ALTER TABLE call_files ADD COLUMN tr_text TEXT');
if (!hasColumn('call_files', 'tr_segments')) db.exec('ALTER TABLE call_files ADD COLUMN tr_segments TEXT');
if (!hasColumn('call_files', 'tr_error')) db.exec('ALTER TABLE call_files ADD COLUMN tr_error TEXT');
if (!hasColumn('call_files', 'tr_at')) db.exec('ALTER TABLE call_files ADD COLUMN tr_at TEXT');
// how long the recording was, for each account's monthly transcription hours
if (!hasColumn('call_files', 'tr_seconds')) db.exec('ALTER TABLE call_files ADD COLUMN tr_seconds INTEGER NOT NULL DEFAULT 0');
if (!hasColumn('call_files', 'tr_progress')) db.exec('ALTER TABLE call_files ADD COLUMN tr_progress INTEGER NOT NULL DEFAULT 0');

db.exec(`CREATE TABLE IF NOT EXISTS lead_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
)`);
db.exec('CREATE INDEX IF NOT EXISTS lead_activity_lead ON lead_activity(lead_id)');
// leads made from a booked call (source 'booking'): not something you dialled, so they never count as
// your booking, never go in the dial queue and never set off "a lead is added" automations.
if (!hasColumn('leads', 'source')) db.exec("ALTER TABLE leads ADD COLUMN source TEXT NOT NULL DEFAULT ''");
// every booked call that's been given its lead, so a lead you delete isn't made again
db.exec(`CREATE TABLE IF NOT EXISTS auto_lead_calls (call_id TEXT PRIMARY KEY, lead_id INTEGER, at TEXT NOT NULL)`);

/** Who is making changes right now (e.g. Alfred over MCP). Wrap work in actor.run('Alfred', fn). */
export const actor = new AsyncLocalStorage();

/**
 * Note something that happened to a lead. `merge` (minutes): if the last entry of the same kind is
 * that recent, replace it instead of adding another (typing in a box saves many times).
 */
export function logActivity(leadId, kind, text, { detail = '', merge = 0 } = {}) {
  const id = Number(leadId);
  if (!id || !text) return;
  const now = new Date().toISOString();
  const by = actor.getStore() || '';
  if (merge) {
    const last = db.prepare('SELECT id, kind, at, actor FROM lead_activity WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get(id);
    if (last && last.kind === kind && last.actor === by && Date.now() - Date.parse(last.at) < merge * 60000) {
      db.prepare('UPDATE lead_activity SET text = ?, detail = ?, at = ? WHERE id = ?').run(String(text).slice(0, 300), String(detail).slice(0, 2000), now, last.id);
      return;
    }
  }
  if (!db.prepare('SELECT 1 FROM leads WHERE id = ?').get(id)) return;
  db.prepare('INSERT INTO lead_activity(lead_id, kind, text, detail, actor, at) VALUES(?, ?, ?, ?, ?, ?)').run(id, kind, String(text).slice(0, 300), String(detail).slice(0, 2000), by, now);
}

export const leadActivity = (leadId) =>
  db.prepare('SELECT * FROM lead_activity WHERE lead_id = ? ORDER BY at, id').all(Number(leadId)).map((r) => ({ id: r.id, kind: r.kind, text: r.text, detail: r.detail, actor: r.actor, at: r.at }));

/**
 * A lead's calls for its timeline: every call with that person in the lead's offer (same mobile, email
 * or name, or the call linked to the lead), with its outcome, package, cash and the notes on it. Shaped
 * like activity entries (kind 'callrec') so the history shows them among everything else by time.
 */
export function leadCallEntries(lead) {
  const pk = phoneKey(lead.phone || '');
  const em = String(lead.email || '').trim().toLowerCase();
  const names = [lead.contact, lead.business].map((x) => String(x || '').trim().toLowerCase()).filter((x) => x.length >= 3);
  const linked = lead.call?.id ?? lead.call_id;
  const rows = db
    .prepare(`SELECT * FROM calls WHERE offer_id = ? AND status != 'cancelled' ORDER BY start`)
    .all(lead.offerId ?? lead.offer_id)
    .filter(
      (c) =>
        c.id === linked ||
        (pk && phoneKey(c.phone || '') === pk) ||
        (em && String(c.email || '').trim().toLowerCase() === em) ||
        names.includes(String(c.prospect || '').trim().toLowerCase())
    );
  let recNotes = () => [];
  try {
    const q = db.prepare(
      `SELECT n.at_sec, n.text, coalesce(n.guest_name, nullif(u.name, ''), u.username, 'Someone') AS who
         FROM call_notes n LEFT JOIN users u ON u.id = n.user_id WHERE n.call_id = ? ORDER BY n.file_id, coalesce(n.at_sec, 1e12)`
    );
    recNotes = (id) => q.all(id);
  } catch {} // no recording notes table yet
  const clock = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  const LABEL = { no_show: 'No show', closed: 'Closed', not_interested: 'Not interested', callback: 'Callback', unqualified: 'Unqualified' };
  return rows.map((c) => {
    const out =
      c.outcome && c.outcome !== 'pending'
        ? `${LABEL[c.outcome] || c.outcome}${c.sub_outcome ? `, ${c.sub_outcome}` : ''}`
        : Date.parse(c.start) > Date.now()
          ? 'Coming up'
          : 'No outcome yet';
    const sold = c.outcome === 'closed' ? `. ${c.service ? `${c.service}, ` : ''}$${Number(c.cash || 0).toLocaleString('en-AU', { maximumFractionDigits: 2 })} collected` : '';
    const notes = recNotes(c.id).map((n) => `${n.at_sec != null ? `[${clock(n.at_sec)}] ` : ''}${n.who}: ${n.text}`);
    const detail = [c.notes ? `Call notes: ${c.notes}` : '', ...notes].filter(Boolean).join('\n');
    return { id: `call-${c.id}`, kind: 'callrec', text: `${c.kind || 'Call'}: ${out}${sold}`, detail, actor: '', at: c.start, href: `/calls/${encodeURIComponent(c.id)}` };
  });
}
/** Activity plus the person's calls, oldest first (the history shows newest first). */
export const leadTimeline = (lead) => [...leadActivity(lead.id), ...leadCallEntries(lead)].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

/** A note you write on a lead: the first line is the headline, the rest shows under it. */
export function addLeadNote(leadId, text) {
  const t = String(text || '').trim().slice(0, 2000);
  if (!t) throw new Error('Write the note first');
  const first = t.split('\n')[0];
  const head = first.slice(0, 300);
  // a long first line carries on in the body; otherwise the body is the lines after it
  const rest = first.length > 300 ? t.slice(300) : t.slice(first.length).trim();
  logActivity(leadId, 'note', head, { detail: rest });
}

const FIELD_NAME = { business: 'Business', contact: 'Name', phone: 'Mobile', email: 'Email', suburb: 'Suburb', category: 'Category', score: 'Score' };

/** One line per field that changed: "Email added: a@b.com", "Mobile changed from 04.. to 04..". */
function logLeadEdits(leadId, cur, f) {
  const curRow = { business: cur.business, contact: cur.contact, phone: cur.phone, email: cur.email, suburb: cur.suburb, category: cur.category, score: cur.score };
  for (const [k, label] of Object.entries(FIELD_NAME)) {
    if (!(k in f)) continue;
    const a = curRow[k] ?? '';
    const b = f[k] ?? '';
    if (String(a) === String(b)) continue;
    if (a === '' || a === null) logActivity(leadId, 'edit', `${label} added: ${b}`);
    else if (b === '' || b === null) logActivity(leadId, 'edit', `${label} removed (was ${a})`);
    else logActivity(leadId, 'edit', `${label} changed from ${a} to ${b}`);
  }
  if ('notes' in f && f.notes !== cur.notes)
    logActivity(leadId, 'notes', f.notes ? (cur.notes ? 'Notes edited' : 'Notes added') : 'Notes cleared', { detail: f.notes, merge: 15 });
  if ('extra' in f && f.extra !== JSON.stringify(cur.extra)) {
    const before = new Map(cur.extra);
    const after = new Map(JSON.parse(f.extra));
    const changed = [...after].filter(([k, v]) => before.get(k) !== v).map(([k]) => k);
    const gone = [...before.keys()].filter((k) => !after.has(k));
    const words = [...changed.map((k) => (before.has(k) ? `${k} changed` : `${k} added`)), ...gone.map((k) => `${k} removed`)];
    if (words.length) logActivity(leadId, 'details', `Details: ${words.join(', ')}`, { merge: 15 });
  }
  if ('follow_up' in f && !('call_id' in f) && (f.follow_up || null) !== (cur.followUp || null))
    logActivity(leadId, 'edit', f.follow_up ? `Follow-up set to ${niceDay(f.follow_up)}` : 'Follow-up cleared');
}

export function niceDay(d) {
  return new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
}
export function niceWhen(iso) {
  return new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: getSettings().timezone }).format(new Date(iso));
}

export const DIAL_OUTCOMES = SDR_FIELDS;

export function phoneKey(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('61')) d = '0' + d.slice(2);
  return d.length >= 8 ? d.slice(-9) : null;
}

// Words people write in a Call 1/2/3 cell, mapped to an outcome. Anything else stays as plain text.
export function guessOutcome(text) {
  const t = String(text || '').toLowerCase().trim();
  if (!t) return null;
  if (/wrong|disconn|invalid|not in service|bad n/.test(t)) return 'wrong_no';
  if (/not int|\bni\b|no thanks|not keen|hung up|\bdnc\b|do not call|happy with|already (paid|have|has|got|using|use)|not looking|no need|don'?t need/.test(t)) return 'not_interested';
  if (/book/.test(t)) return 'booked';
  if (/inbound|called (me |us )?back|returned (my |the )?call|rang (me )?back/.test(t)) return 'inbound';
  if (/call ?back|\bcb\b|follow|later|busy/.test(t)) return 'callback';
  if (/no ?ans|\bna\b|n\/a|\bvm\b|voice ?mail|no pick|rang out|left msg|left message|\bnr\b/.test(t)) return 'no_answer';
  return null;
}

/** A counted history entry moves a day tally: DMs count on DM Setting, calls on Dialling. */
function bumpEntry(offerId, d, delta) {
  if (d.channel === 'dm') {
    if (DM_FIELDS.includes(d.outcome)) bumpDm(offerId, d.date, d.outcome, delta);
  } else if (SDR_FIELDS.includes(d.outcome)) bumpSdr(offerId, d.date, d.outcome, delta);
}

function bumpSdr(offerId, date, key, delta) {
  const cur = sdrDay(offerId, date) || Object.fromEntries(SDR_FIELDS.map((k) => [k, 0]));
  cur[key] = Math.max(0, (cur[key] || 0) + delta);
  upsertSdr(offerId, date, cur);
}

const LEAD_TEXT = { business: 120, contact: 120, phone: 40, email: 160, suburb: 80, category: 80 };

function leadFields(o) {
  const f = {};
  for (const [k, max] of Object.entries(LEAD_TEXT)) if (k in o) f[k] = String(o[k] ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
  if ('phone' in f) f.phone_key = phoneKey(f.phone);
  if ('score' in o) {
    const n = parseFloat(String(o.score ?? '').replace(/[^\d.-]/g, ''));
    f.score = Number.isFinite(n) ? n : null;
  }
  if ('followUp' in o) f.follow_up = /^\d{4}-\d{2}-\d{2}$/.test(o.followUp || '') ? o.followUp : null;
  if ('notes' in o) f.notes = String(o.notes ?? '').slice(0, 4000);
  if ('extra' in o) {
    const list = (Array.isArray(o.extra) ? o.extra : [])
      .map(([k, v]) => [String(k).trim().slice(0, 60), String(v ?? '').trim().slice(0, 1000)])
      .filter(([k, v]) => k && v);
    f.extra = JSON.stringify(list.slice(0, 40));
  }
  return f;
}

const LEAD_SELECT = `
  SELECT l.*, c.start AS c_start, c.outcome AS c_outcome, c.cash AS c_cash, c.status AS c_status, c.title AS c_title, c.offer_id AS c_offer
  FROM leads l LEFT JOIN calls c ON c.id = l.call_id`;

function shapeColdLead(r, dials) {
  if (!r) return null;
  const last = dials.filter((d) => SDR_FIELDS.includes(d.outcome) || (d.channel === 'dm' && DM_FIELDS.includes(d.outcome))).at(-1) || null;
  const call = r.call_id && r.c_start ? { id: r.call_id, start: r.c_start, outcome: r.c_outcome, cash: r.c_cash, title: r.c_title, cancelled: r.c_status === 'cancelled' } : null;
  let stage = last?.outcome || 'new';
  if (call && !call.cancelled) stage = call.outcome && call.outcome !== 'pending' ? 'call_' + call.outcome : 'booked';
  return {
    id: r.id,
    business: r.business,
    contact: r.contact,
    phone: r.phone,
    email: r.email,
    suburb: r.suburb,
    category: r.category,
    score: r.score,
    scoreTicks: (() => {
      try {
        return r.score_ticks ? JSON.parse(r.score_ticks) : null;
      } catch {
        return null;
      }
    })(),
    followUp: r.follow_up,
    notes: r.notes,
    extra: JSON.parse(r.extra || '[]'),
    call,
    stage,
    source: r.source || '',
    offerId: r.offer_id,
    // the reason given with the outcome that set the status
    reason: call && !call.cancelled && call.outcome && call.outcome !== 'pending' ? '' : last?.reason || '',
    doNotContact: parseDnc(r.dnc),
    dncNote: r.dnc_note || '',
    dncAt: r.dnc_at || null,
    dials,
    attempts: dials.filter((d) => d.channel === 'call' && d.outcome !== 'inbound').length,
    lastDialOn: dials.filter((d) => d.date).at(-1)?.date || null,
    lastContactAt: dials.filter((d) => d.date).at(-1)?.at || null,
    updatedAt: r.updated_at
  };
}

const shapeDial = (d) => ({ id: d.id, date: d.date, outcome: d.outcome, cbTime: d.cb_time || null, reason: d.reason || '', channel: d.channel || 'call', subject: d.subject || '', label: d.label, note: d.note, counted: !!d.counted, at: d.at, extId: d.ext_id || null });

export function getColdLead(offerId, id) {
  const r = db.prepare(`${LEAD_SELECT} WHERE l.id = ? AND l.offer_id = ?`).get(Number(id), offerId);
  if (!r) return null;
  return shapeColdLead(r, db.prepare('SELECT * FROM lead_dials WHERE lead_id = ? ORDER BY (date IS NULL) DESC, at, id').all(r.id).map(shapeDial));
}

export function coldLeads(offerId) {
  const rows = db.prepare(`${LEAD_SELECT} WHERE l.offer_id = ? ORDER BY l.id`).all(offerId);
  const by = new Map(rows.map((r) => [r.id, []]));
  for (const d of db.prepare('SELECT * FROM lead_dials WHERE offer_id = ? ORDER BY (date IS NULL) DESC, at, id').all(offerId)) by.get(d.lead_id)?.push(shapeDial(d));
  return rows.map((r) => shapeColdLead(r, by.get(r.id)));
}

export const coldLeadCount = (offerId) => db.prepare('SELECT COUNT(*) n FROM leads WHERE offer_id = ?').get(offerId).n;

function insertLead(offerId, f) {
  const now = new Date().toISOString();
  const row = { business: '', contact: '', phone: '', phone_key: null, email: '', suburb: '', category: '', score: null, follow_up: null, notes: '', extra: '[]', ...f };
  return db
    .prepare(
      `INSERT INTO leads(offer_id, business, contact, phone, phone_key, email, suburb, category, score, follow_up, notes, extra, created_at, updated_at)
       VALUES(@offerId, @business, @contact, @phone, @phone_key, @email, @suburb, @category, @score, @follow_up, @notes, @extra, @now, @now)`
    )
    .run({ ...row, offerId, now }).lastInsertRowid;
}

const needsName = (f) => !f.business && !f.contact && !f.phone;

export function createColdLead(offerId, o) {
  const f = leadFields(o);
  if (needsName(f)) throw new Error('Add a business, a name or a number');
  const id = insertLead(offerId, f);
  logActivity(id, 'created', 'Lead added');
  return getColdLead(offerId, id);
}

export function updateColdLead(offerId, id, patch, { log = true } = {}) {
  const f = leadFields(patch);
  if ('callId' in patch) {
    const cid = patch.callId ? String(patch.callId) : null;
    if (cid && !getCall(cid)) throw new Error('That call is gone');
    f.call_id = cid;
    if (cid) {
      db.prepare('UPDATE calls SET offer_id = ? WHERE id = ?').run(offerId, cid);
      f.follow_up = dayKey(db.prepare('SELECT start FROM calls WHERE id = ?').get(cid).start, getSettings().timezone);
    } else {
      // unlinking: drop the follow-up date that came from that call
      const was = db.prepare('SELECT l.follow_up, c.start FROM leads l LEFT JOIN calls c ON c.id = l.call_id WHERE l.id = ?').get(Number(id));
      if (was?.start && was.follow_up === dayKey(was.start, getSettings().timezone)) f.follow_up = null;
    }
  }
  const cur = getColdLead(offerId, id);
  if (!cur) return null;
  if (needsName({ business: f.business ?? cur.business, contact: f.contact ?? cur.contact, phone: f.phone ?? cur.phone })) throw new Error('Add a business, a name or a number');
  const keys = Object.keys(f);
  if (log) logLeadEdits(cur.id, cur, f);
  if (log && 'call_id' in f && (f.call_id || null) !== (cur.call?.id || null)) {
    const c = f.call_id && db.prepare('SELECT title, start FROM calls WHERE id = ?').get(f.call_id);
    logActivity(cur.id, 'call', c ? `Linked to the call ${c.title ? `"${c.title}" ` : ''}on ${niceWhen(c.start)}` : 'Call unlinked');
  }
  if (keys.length)
    db.prepare(`UPDATE leads SET ${keys.map((k) => `${k} = @${k}`).join(', ')}, updated_at = @now WHERE id = @id AND offer_id = @offerId`).run({
      ...f,
      now: new Date().toISOString(),
      id: Number(id),
      offerId
    });
  return getColdLead(offerId, id);
}

/** Delete a lead and take every dial it logged back off the day tallies. */
export function deleteColdLead(offerId, id) {
  db.transaction(() => {
    const l = db.prepare('SELECT id FROM leads WHERE id = ? AND offer_id = ?').get(Number(id), offerId);
    if (!l) return;
    for (const d of db.prepare('SELECT * FROM lead_dials WHERE lead_id = ? AND counted = 1').all(l.id)) bumpEntry(offerId, d, -1);
    db.prepare('DELETE FROM lead_dials WHERE lead_id = ?').run(l.id);
    db.prepare('DELETE FROM lead_tasks WHERE lead_id = ?').run(l.id);
    db.prepare('DELETE FROM leads WHERE id = ?').run(l.id);
  })();
}

/** Log one dial on a lead. It counts on `date` in the SDR tallies. */
export const cleanTime = (t) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(t || '') ? t : null);

export function logDial(offerId, leadId, { outcome, date, followUp, followUpTime, note, reason, channel }) {
  // a DM-setting offer logs DMs that count on DM Setting; everything else is a dial that counts on Dialling
  const dm = channel === 'dm';
  if (!(dm ? DM_FIELDS : SDR_FIELDS).includes(outcome)) throw new Error('Unknown outcome');
  return db.transaction(() => {
    const l = db.prepare('SELECT id, follow_up FROM leads WHERE id = ? AND offer_id = ?').get(Number(leadId), offerId);
    if (!l) return null;
    // a call your phone system (Aircall etc.) logged in the last half hour, still without an outcome:
    // the outcome goes on that entry (with its recording) instead of a second one
    const auto = dm
      ? null
      : db
          .prepare("SELECT id FROM lead_dials WHERE lead_id = ? AND channel = 'call' AND outcome IS NULL AND counted = 0 AND ext_id LIKE '%:call:%' AND at > ? ORDER BY at DESC LIMIT 1")
          .get(l.id, new Date(Date.now() - 30 * 60e3).toISOString());
    if (auto) {
      db.prepare('UPDATE lead_dials SET date = ?, outcome = ?, reason = ?, cb_time = ?, note = ?, counted = 1, prev_follow_up = ? WHERE id = ?').run(
        date,
        outcome,
        cleanReason(reason),
        outcome === 'callback' ? cleanTime(followUpTime) : null,
        String(note || '').slice(0, 1000),
        l.follow_up,
        auto.id
      );
    } else
    db.prepare('INSERT INTO lead_dials(lead_id, offer_id, date, outcome, channel, reason, cb_time, note, counted, prev_follow_up, at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)').run(
      l.id,
      offerId,
      date,
      outcome,
      dm ? 'dm' : 'call',
      cleanReason(reason),
      outcome === 'callback' ? cleanTime(followUpTime) : null,
      String(note || '').slice(0, 1000),
      l.follow_up,
      // stamped now, unless it's being logged for another day
      dayKey(Date.now(), getSettings().timezone) === date ? new Date().toISOString() : atFrom(date, '12:00')
    );
    bumpEntry(offerId, { channel: dm ? 'dm' : 'call', date, outcome }, 1);
    if (dm) {
      db.prepare('UPDATE leads SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), l.id);
      return getColdLead(offerId, l.id);
    }
    const fu = outcome === 'callback' || outcome === 'no_answer' ? (/^\d{4}-\d{2}-\d{2}$/.test(followUp || '') ? followUp : null) : null;
    db.prepare('UPDATE leads SET follow_up = ?, updated_at = ? WHERE id = ?').run(fu, new Date().toISOString(), l.id);
    if (outcome === 'booked') linkLeadCalls();
    return getColdLead(offerId, l.id);
  })();
}

/** Remove one dial (undo). Counted dials come back off the tally for their day. */
export function removeDial(offerId, leadId, dialId) {
  return db.transaction(() => {
    const d = db.prepare('SELECT * FROM lead_dials WHERE id = ? AND lead_id = ? AND offer_id = ?').get(Number(dialId), Number(leadId), offerId);
    if (!d) return getColdLead(offerId, leadId);
    if (d.counted) bumpEntry(offerId, d, -1);
    // undoing the latest dial puts the follow-up date back to what it was before that dial
    // (counted dials, and callbacks added by hand, are the entries that move the follow-up date)
    const moves = `(counted = 1 OR (outcome = 'callback' AND label = ''))`;
    const latest = db.prepare(`SELECT MAX(id) id FROM lead_dials WHERE lead_id = ? AND ${moves}`).get(d.lead_id).id;
    if ((d.counted || (d.outcome === 'callback' && !d.label)) && latest === d.id) db.prepare('UPDATE leads SET follow_up = ?, updated_at = ? WHERE id = ?').run(d.prev_follow_up, new Date().toISOString(), d.lead_id);
    // a phone-system call you'd given an outcome: undo takes the outcome off and keeps the call (and its
    // recording); removing it again deletes it
    if (d.counted && /:call:/.test(d.ext_id || '')) db.prepare("UPDATE lead_dials SET outcome = NULL, reason = '', cb_time = NULL, counted = 0 WHERE id = ?").run(d.id);
    else db.prepare('DELETE FROM lead_dials WHERE id = ?').run(d.id);
    return getColdLead(offerId, leadId);
  })();
}

/**
 * Bring in rows from a spreadsheet. A row matches an existing lead by mobile, then email, then
 * business name. Matches only fill in blanks and refresh the research columns, so anything logged
 * in the app (dials, notes, follow-ups) is never overwritten.
 */
export function importColdLeads(offerId, rows) {
  const out = { added: 0, updated: 0, skipped: 0 };
  db.transaction(() => {
    const existing = db.prepare('SELECT * FROM leads WHERE offer_id = ?').all(offerId);
    const byPhone = new Map(existing.filter((l) => l.phone_key).map((l) => [l.phone_key, l]));
    const byEmail = new Map(existing.filter((l) => l.email).map((l) => [l.email.toLowerCase(), l]));
    const byName = new Map(existing.filter((l) => l.business).map((l) => [l.business.toLowerCase(), l]));
    const hasHistory = db.prepare("SELECT 1 FROM lead_dials WHERE lead_id = ? AND counted = 0 AND label != '' AND date IS NULL LIMIT 1");
    const addHistory = db.prepare("INSERT INTO lead_dials(lead_id, offer_id, date, outcome, channel, label, counted, at) VALUES(?, ?, NULL, ?, ?, ?, 0, ?)");
    const now = new Date().toISOString();
    for (const raw of (rows || []).slice(0, 5000)) {
      const f = leadFields(raw);
      if (needsName(f)) {
        out.skipped++;
        continue;
      }
      const match = (f.phone_key && byPhone.get(f.phone_key)) || (f.email && byEmail.get(f.email.toLowerCase())) || (f.business && byName.get(f.business.toLowerCase()));
      let id;
      if (match) {
        const sets = {};
        for (const k of ['business', 'contact', 'phone', 'phone_key', 'email', 'suburb', 'category', 'notes', 'follow_up'])
          if (f[k] && !match[k]) sets[k] = f[k];
        if (f.score != null) sets.score = f.score;
        if ('extra' in f) {
          const merged = new Map(JSON.parse(match.extra || '[]'));
          for (const [k, v] of JSON.parse(f.extra)) merged.set(k, v);
          sets.extra = JSON.stringify([...merged]);
        }
        const keys = Object.keys(sets);
        if (keys.length) db.prepare(`UPDATE leads SET ${keys.map((k) => `${k} = @${k}`).join(', ')}, updated_at = @now WHERE id = @id`).run({ ...sets, now, id: match.id });
        const filled = keys.filter((k) => FIELD_NAME[k]).map((k) => FIELD_NAME[k].toLowerCase());
        if (filled.length || 'extra' in sets) logActivity(match.id, 'import', `Updated from an import${filled.length ? `: ${filled.join(', ')} filled in` : ''}`);
        Object.assign(match, sets);
        id = match.id;
        out.updated++;
      } else {
        id = insertLead(offerId, f);
        logActivity(id, 'import', 'Added from an import');
        const row = { id, ...f };
        if (f.phone_key) byPhone.set(f.phone_key, row);
        if (f.email) byEmail.set(f.email.toLowerCase(), row);
        if (f.business) byName.set(f.business.toLowerCase(), row);
        out.added++;
      }
      const history = (Array.isArray(raw.history) ? raw.history : []).map((h) => String(h ?? '').trim().slice(0, 200)).filter(Boolean);
      if (history.length && !hasHistory.get(id)) for (const h of history) addHistory.run(id, offerId, guessOutcome(h.replace(/^[^:]*:\s*/, '')), guessChannel(h), h, now);
    }
  })();
  return out;
}

/**
 * Match booked leads to calendar calls: same mobile, then same email, then the business or contact
 * name in the event title or guest name. Every offer uses the same booking-call titles, so a call can
 * land on any offer; once it matches a lead it is moved onto that lead's offer.
 */
export function linkLeadCalls() {
  const n = matchLeadCalls();
  ensureBookingLeads();
  syncCallFollowUps();
  return n;
}

/**
 * A booked lead's follow-up date is its call's date, so the list, the lead page and sorting all show
 * when the call is. Kept in step on every calendar sync, so a rescheduled call moves it too.
 */
export function syncCallFollowUps({ log = true } = {}) {
  const tz = getSettings().timezone;
  const rows = db
    .prepare("SELECT l.id, l.follow_up, c.start FROM leads l JOIN calls c ON c.id = l.call_id WHERE c.status != 'cancelled'")
    .all();
  const set = db.prepare('UPDATE leads SET follow_up = ?, updated_at = ? WHERE id = ?');
  let n = 0;
  for (const r of rows) {
    const day = dayKey(r.start, tz);
    if (r.follow_up !== day) {
      set.run(day, new Date().toISOString(), r.id);
      if (log && r.follow_up) logActivity(r.id, 'call', `Call moved to ${niceWhen(r.start)} (changed on the calendar)`);
      n++;
    }
  }
  return n;
}

function matchLeadCalls() {
  const leads = db
    .prepare(
      `SELECT l.*, (SELECT MIN(date) FROM lead_dials d WHERE d.lead_id = l.id AND d.outcome = 'booked') AS booked_on
       FROM leads l LEFT JOIN calls c ON c.id = l.call_id JOIN offers o ON o.id = l.offer_id
       WHERE (l.call_id IS NULL OR c.id IS NULL OR c.status = 'cancelled')
         -- only offers where you take the calls; a DM-setting lead must never pull in someone's call
         AND (',' || o.roles || ',') LIKE '%,closing,%' AND ${ownOffers('l.offer_id')}`
    )
    .all()
    .filter((l) => l.booked_on);
  if (!leads.length) return 0;
  // a lead made from the booking gives the call up to the lead you dialled (and is folded into it)
  const taken = new Set(db.prepare("SELECT call_id FROM leads WHERE call_id IS NOT NULL AND source != 'booking'").all().map((r) => r.call_id));
  const calls = db.prepare(`SELECT id, title, prospect, email, phone, start FROM calls WHERE status != 'cancelled' AND ${ownOffers()} ORDER BY start`).all();
  // the follow-up becomes the call's day straight away, so the next follow-up sync only logs real moves
  const set = db.prepare('UPDATE leads SET call_id = ?, follow_up = ?, updated_at = ? WHERE id = ?');
  const move = db.prepare('UPDATE calls SET offer_id = ? WHERE id = ?');
  const tz = getSettings().timezone;
  let linked = 0;
  for (const l of leads) {
    const from = new Date(l.booked_on + 'T00:00:00Z').getTime() - 2 * 864e5;
    const open = calls.filter((c) => !taken.has(c.id) && new Date(c.start).getTime() >= from);
    const names = [l.business, l.contact].map((s) => s.toLowerCase().trim()).filter((s) => s.length >= 4);
    const hit =
      (l.phone_key && open.find((c) => phoneKey(c.phone) === l.phone_key)) ||
      (l.email && open.find((c) => c.email?.toLowerCase() === l.email.toLowerCase())) ||
      open.find((c) => names.some((n) => `${c.title} ${c.prospect}`.toLowerCase().includes(n)));
    if (hit) {
      taken.add(hit.id);
      for (const b of db.prepare("SELECT id FROM leads WHERE call_id = ? AND source = 'booking'").all(hit.id)) foldLead(b.id, l.id);
      set.run(hit.id, dayKey(hit.start, tz), new Date().toISOString(), l.id);
      move.run(l.offer_id, hit.id);
      logActivity(l.id, 'call', `Matched to the booked call ${hit.title ? `"${hit.title}" ` : ''}on ${niceWhen(hit.start)} from your calendar`);
      linked++;
    }
  }
  return linked;
}

/** Move a booking-made lead's history onto another lead and remove it. */
function foldLead(fromId, intoId) {
  db.prepare('UPDATE lead_activity SET lead_id = ? WHERE lead_id = ?').run(intoId, fromId);
  db.prepare('UPDATE auto_lead_calls SET lead_id = ? WHERE lead_id = ?').run(intoId, fromId);
  db.prepare('UPDATE lead_tasks SET lead_id = ? WHERE lead_id = ?').run(intoId, fromId);
  db.prepare("DELETE FROM leads WHERE id = ? AND source = 'booking'").run(fromId);
}

/** The lead a person on a call belongs to in that offer: same mobile, then email, then name. */
export function leadForPerson(offerId, { phone, email, name }) {
  const pk = phoneKey(phone || '');
  const em = String(email || '').trim().toLowerCase();
  const nm = String(name || '').trim().toLowerCase();
  return (
    (pk && db.prepare('SELECT * FROM leads WHERE offer_id = ? AND phone_key = ? ORDER BY id LIMIT 1').get(offerId, pk)) ||
    (em && db.prepare("SELECT * FROM leads WHERE offer_id = ? AND lower(trim(email)) = ? AND email != '' ORDER BY id LIMIT 1").get(offerId, em)) ||
    (nm.length >= 3 && db.prepare("SELECT * FROM leads WHERE offer_id = ? AND (lower(trim(contact)) = ? OR lower(trim(business)) = ?) ORDER BY id LIMIT 1").get(offerId, nm, nm)) ||
    null
  );
}

/**
 * Every booked call gets a lead: the person's lead if they already have one in that offer, otherwise a
 * new one from what the booking says (name, email, mobile). Calls from the last 60 days and coming up,
 * on offers where you take the calls. Never logs a dial, so Dialling and "who booked it" don't change.
 */
export function ensureBookingLeads({ all = false } = {}) {
  // every sync looks back 60 days; the Leads page button goes back through every booked call
  const since = all ? '0000' : new Date(Date.now() - 60 * 864e5).toISOString();
  const calls = db
    .prepare(
      `SELECT c.* FROM calls c JOIN offers o ON o.id = c.offer_id
        WHERE c.status != 'cancelled' AND c.start >= ? AND (',' || o.roles || ',') LIKE '%,closing,%' AND ${ownOffers('c.offer_id')}
          AND c.id NOT IN (SELECT call_id FROM auto_lead_calls) ORDER BY c.start`
    )
    .all(since);
  const mark = db.prepare('INSERT OR IGNORE INTO auto_lead_calls(call_id, lead_id, at) VALUES(?, ?, ?)');
  let made = 0;
  for (const c of calls) {
    const now = new Date().toISOString();
    const own = db.prepare('SELECT id FROM leads WHERE call_id = ?').get(c.id);
    if (own) {
      mark.run(c.id, own.id, now);
      continue;
    }
    if (!c.prospect && !c.email && !c.phone) continue;
    const found = leadForPerson(c.offer_id, { phone: c.phone, email: c.email, name: c.prospect });
    db.transaction(() => {
      if (found) {
        // their own booking lead follows their latest call
        const cur = found.call_id && db.prepare('SELECT start, status FROM calls WHERE id = ?').get(found.call_id);
        if (found.source === 'booking' && (!cur || cur.status === 'cancelled' || cur.start < c.start)) db.prepare('UPDATE leads SET call_id = ?, updated_at = ? WHERE id = ?').run(c.id, now, found.id);
        logActivity(found.id, 'call', `Booked a ${c.kind || 'call'} for ${niceWhen(c.start)}`);
        mark.run(c.id, found.id, now);
      } else {
        const f = leadFields({ contact: c.prospect || '', email: c.email || '', phone: c.phone || '' });
        const id = insertLead(c.offer_id, f);
        db.prepare("UPDATE leads SET source = 'booking', call_id = ? WHERE id = ?").run(c.id, id);
        logActivity(id, 'created', `Added from a booked ${c.kind || 'call'} on ${niceWhen(c.start)}`);
        mark.run(c.id, id, now);
        made++;
      }
    })();
  }
  return made;
}

export function linkableCalls(offerId, fromIso) {
  return db
    .prepare(
      `SELECT id, title, prospect, start, offer_id FROM calls
       WHERE status != 'cancelled' AND start >= ? AND id NOT IN (SELECT call_id FROM leads WHERE call_id IS NOT NULL) AND ${ownOffers()}
       ORDER BY (offer_id = ?) DESC, start LIMIT 60`
    )
    .all(fromIso, offerId);
}

// ---------- lead history ----------
// Every dial is a history entry with a date and time. Ones logged from the dialler are stamped
// automatically; these let you add a contact that happened elsewhere, or fix the date and time on
// one (like a Call 1 that came in from the sheet with no date). "counted" says whether it is in the
// Dialling numbers for its day; changing the date, outcome or that switch moves the tally to match.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const ENTRY_TYPES = [...SDR_FIELDS, 'inbound', 'contacted', 'converted', 'not_converted'];
export const CHANNELS = ['call', 'sms', 'email', 'dm'];
const guessChannel = (t) => (/\b(sms|texts?|texted|txt)\b/i.test(t) ? 'sms' : /e-?mail/i.test(t) ? 'email' : 'call');
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** Wall-clock date + time in the business timezone -> ISO instant. */
export function atFrom(date, time) {
  const tz = getSettings().timezone;
  const m = String(time || '').match(TIME_RE);
  const mins = m ? Number(m[1]) * 60 + Number(m[2]) : 12 * 60;
  return new Date(new Date(dayStartIso(date, tz)).getTime() + mins * 60000).toISOString();
}

function entryFields(e) {
  if (!DATE_RE.test(e.date || '')) throw new Error('Pick the date it happened');
  const outcome = e.outcome ? String(e.outcome) : null;
  if (outcome && !ENTRY_TYPES.includes(outcome)) throw new Error('Unknown outcome');
  const channel = CHANNELS.includes(e.channel) ? e.channel : 'call';
  // only calls you made go in the dial numbers (not texts, emails, or them ringing you), and DMs with
  // a DM setting outcome go in the DM Setting numbers
  const counted = !!e.counted && (channel === 'dm' ? DM_FIELDS.includes(outcome) : channel === 'call' && SDR_FIELDS.includes(outcome));
  if (e.counted && !outcome) throw new Error('Pick an outcome to count it');
  const at = atFrom(e.date, e.time);
  return {
    date: dayKey(at, getSettings().timezone),
    at,
    outcome,
    channel,
    counted,
    subject: String(e.subject ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
    reason: outcome ? cleanReason(e.reason) : '',
    // long enough for a whole email body
    note: String(e.note ?? '').replace(/\r\n/g, '\n').slice(0, 20000),
    extId: e.extId ? String(e.extId).trim().slice(0, 200) : null
  };
}

export function addLeadEntry(offerId, leadId, e) {
  const f = entryFields(e);
  return db.transaction(() => {
    const l = db.prepare('SELECT id, follow_up FROM leads WHERE id = ? AND offer_id = ?').get(Number(leadId), offerId);
    if (!l) return null;
    if (f.extId) {
      const seen = db.prepare('SELECT id FROM lead_dials WHERE lead_id = ? AND ext_id = ?').get(l.id, f.extId);
      if (seen) return { ...getColdLead(offerId, l.id), duplicateOf: seen.id };
    }
    const ins = db.prepare('INSERT INTO lead_dials(lead_id, offer_id, date, outcome, reason, channel, subject, note, ext_id, counted, at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      l.id, offerId, f.date, f.outcome, f.reason, f.channel, f.subject, f.note, f.extId, f.counted ? 1 : 0, f.at
    );
    if (f.counted) bumpEntry(offerId, f, 1);
    // a callback added by hand sets the lead's follow-up date (undo puts the old one back)
    const fu = f.outcome === 'callback' && /^\d{4}-\d{2}-\d{2}$/.test(e.followUp || '') ? e.followUp : null;
    if (fu) {
      db.prepare('UPDATE lead_dials SET prev_follow_up = ?, cb_time = ? WHERE id = ?').run(l.follow_up, cleanTime(e.followUpTime), ins.lastInsertRowid);
      db.prepare('UPDATE leads SET follow_up = ?, updated_at = ? WHERE id = ?').run(fu, new Date().toISOString(), l.id);
    } else db.prepare('UPDATE leads SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), l.id);
    return getColdLead(offerId, l.id);
  })();
}

export function updateLeadEntry(offerId, leadId, dialId, e) {
  return db.transaction(() => {
    const d = db.prepare('SELECT * FROM lead_dials WHERE id = ? AND lead_id = ? AND offer_id = ?').get(Number(dialId), Number(leadId), offerId);
    if (!d) return null;
    const was = d.date ? wallClock(d.at, getSettings().timezone) : {};
    const f = entryFields({ ...was, outcome: d.outcome, reason: d.reason, channel: d.channel, subject: d.subject, note: d.note, extId: d.ext_id, counted: !!d.counted, ...e });
    if (d.counted) bumpEntry(offerId, d, -1);
    if (f.counted) bumpEntry(offerId, f, 1);
    db.prepare('UPDATE lead_dials SET date = ?, at = ?, outcome = ?, reason = ?, channel = ?, subject = ?, note = ?, counted = ? WHERE id = ?').run(
      f.date, f.at, f.outcome, f.reason, f.channel, f.subject, f.note, f.counted ? 1 : 0, d.id
    );
    return getColdLead(offerId, leadId);
  })();
}

// ---------- contact consent ----------
// A lead can ask not to be called, texted or emailed (or all three). The app warns and keeps them out
// of the call queue; the MCP refuses to log outbound contact on a channel they opted out of.

const DNC_CHANNELS = ['call', 'sms', 'email'];
function parseDnc(v) {
  const set = String(v || '').split(',').map((x) => x.trim());
  return DNC_CHANNELS.filter((c) => set.includes(c));
}
const CHANNEL_WORD = { call: 'calls', sms: 'texts', email: 'emails' };

/**
 * Opt a lead out of (block) or back into (allow) channels. Each change also goes in the lead's
 * history as a note on that channel, so you can see when and why.
 */
export function setConsent(offerId, leadId, { block = [], allow = [], note = '' }) {
  const expand = (list) => (list.includes('all') ? DNC_CHANNELS : DNC_CHANNELS.filter((c) => list.includes(c)));
  const add = expand(block);
  const remove = expand(allow);
  return db.transaction(() => {
    const r = db.prepare('SELECT * FROM leads WHERE id = ? AND offer_id = ?').get(Number(leadId), offerId);
    if (!r) return null;
    const before = parseDnc(r.dnc);
    const after = DNC_CHANNELS.filter((c) => (before.includes(c) || add.includes(c)) && !remove.includes(c));
    const added = after.filter((c) => !before.includes(c));
    const removed = before.filter((c) => !after.includes(c));
    if (!added.length && !removed.length) return getColdLead(offerId, r.id);
    const now = new Date().toISOString();
    const why = String(note || '').trim().slice(0, 500);
    db.prepare('UPDATE leads SET dnc = ?, dnc_note = ?, dnc_at = ?, updated_at = ? WHERE id = ?').run(
      after.join(','),
      after.length ? why || (added.length ? '' : r.dnc_note) : '',
      after.length ? (added.length ? now : r.dnc_at) : null,
      now,
      r.id
    );
    const tz = getSettings().timezone;
    const day = dayKey(now, tz);
    const log = db.prepare("INSERT INTO lead_dials(lead_id, offer_id, date, outcome, channel, label, note, counted, at) VALUES(?, ?, ?, NULL, ?, ?, ?, 0, ?)");
    for (const c of added) log.run(r.id, offerId, day, c, 'Opted out', `Asked not to get ${CHANNEL_WORD[c]}${why ? `: ${why}` : ''}`, now);
    for (const c of removed) log.run(r.id, offerId, day, c, 'Opted back in', `OK to contact by ${CHANNEL_WORD[c]} again${why ? `: ${why}` : ''}`, now);
    return getColdLead(offerId, r.id);
  })();
}

// ---------- second disposition (reason) ----------

function cleanReason(r) {
  const t = String(r ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}

/** Reasons already used on this offer, per outcome, most used first: they join the suggestions. */
export function reasonsUsed(offerId) {
  const out = {};
  for (const r of db
    .prepare("SELECT outcome, reason, COUNT(*) n FROM lead_dials WHERE offer_id = ? AND reason != '' AND outcome IS NOT NULL GROUP BY outcome, reason ORDER BY n DESC")
    .all(offerId))
    (out[r.outcome] ??= []).push(r.reason);
  return out;
}

/** Sub-outcomes already used on this offer's closing calls, per outcome, most used first. */
export function closeReasonsUsed(offerId) {
  const out = {};
  for (const r of db
    .prepare("SELECT outcome, sub_outcome, COUNT(*) n FROM calls WHERE offer_id = ? AND sub_outcome != '' GROUP BY outcome, sub_outcome ORDER BY n DESC")
    .all(offerId))
    (out[r.outcome] ??= []).push(r.sub_outcome);
  return out;
}

// copy the old DM Setting leads into the CRM (once)
moveDmLeads();
