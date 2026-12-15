// Pre-call forms from Tally. Closer Desk asks Tally for new answers every few minutes (it only ever
// calls out to Tally, nothing calls in), matches each one to the person's call by the phone, email
// and name the booking link carried in hidden fields, tags it with your rules, and tells you it's in.
//
// The questions are never copied in by hand: Tally sends them with the answers, so a question added
// or reworded on the form shows up here by itself. Each answer keeps the wording it was given under.
import { db, getSettings, setSetting, phoneKey, niceWhen, getOffer, ownRows, ownOffers, currentUser, asUser, isOwner, ownerId } from './db.js';
import { pushAll } from './push.js';
import { sendMail, mailAccounts } from './mail.js';

const env = process.env;
const API = 'https://api.tally.so';
// each user's own Tally key (Settings), or for the first account the server's TALLY_API_KEY
const tallyKey = () => getSettings()['tally.apiKey'] || (isOwner() ? env.TALLY_API_KEY || '' : '');
export const tallyReady = () => Boolean(tallyKey());
// whose form it is (forms from before separate users belong to the first user)
if (!db.prepare('PRAGMA table_info(forms)').all().some((c) => c.name === 'user_id')) {
  db.exec('ALTER TABLE forms ADD COLUMN user_id INTEGER');
  const first = ownerId();
  if (first != null) db.prepare('UPDATE forms SET user_id = ? WHERE user_id IS NULL').run(first);
}
// answers belong to whoever owns their form
const myAnswers = () => `form_id IN (SELECT id FROM forms WHERE ${ownRows()})`;
const appUrl = () => (env.APP_URL || env.ORIGIN || '').replace(/\/$/, '');

async function tally(path) {
  if (!tallyReady()) throw new Error('Tally is not connected. Add your Tally API key in Settings.');
  const r = await fetch(API + path, { headers: { authorization: `Bearer ${tallyKey()}` }, signal: AbortSignal.timeout(20000) });
  if (r.status === 401 || r.status === 403) throw new Error('Tally turned the API key down. Make a new one in Tally and update it in Settings.');
  if (!r.ok) throw new Error(`Tally answered ${r.status}`);
  return r.json();
}

// ---------- which forms ----------
const shapeForm = (r) =>
  r && {
    id: r.id,
    offerId: r.offer_id,
    name: r.name,
    questions: JSON.parse(r.questions || '[]'),
    addedAt: r.added_at,
    checkedAt: r.checked_at,
    error: r.error || null,
    url: `https://tally.so/r/${r.id}`
  };
export const listForms = () => db.prepare(`SELECT * FROM forms WHERE ${ownRows()} ORDER BY added_at`).all().map(shapeForm);
export const getForm = (id) => shapeForm(db.prepare(`SELECT * FROM forms WHERE id = ? AND ${ownRows()}`).get(String(id)));
export const formForOffer = (offerId) => shapeForm(db.prepare(`SELECT * FROM forms WHERE offer_id = ? AND ${ownRows()} ORDER BY added_at DESC LIMIT 1`).get(offerId));

/** The forms in your Tally account, for picking one in Settings. */
export async function tallyForms() {
  const j = await tally('/forms?limit=100');
  return (j.items || []).map((f) => ({ id: f.id, name: f.name || 'Untitled', status: f.status, submissions: f.numberOfSubmissions ?? null }));
}

export async function addForm(id, offerId) {
  id = String(id || '').trim();
  if (!/^[A-Za-z0-9]{4,20}$/.test(id)) throw new Error('That is not a Tally form id');
  if (offerId != null && !getOffer(offerId)) throw new Error('Pick the offer it is for');
  const other = db.prepare('SELECT user_id FROM forms WHERE id = ?').get(id);
  if (other && currentUser() != null && other.user_id !== currentUser()) throw new Error('That form is already added to another Closer Desk account.');
  const f = await tally(`/forms/${id}`);
  db.prepare('INSERT INTO forms(id, offer_id, name, added_at, user_id) VALUES(?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET offer_id = excluded.offer_id, name = excluded.name').run(
    id,
    offerId ?? null,
    f.name || 'Untitled',
    new Date().toISOString(),
    currentUser()
  );
  // what's already in comes in quietly: no notification or email for old answers
  await checkForm(id, { quiet: true });
  return getForm(id);
}
export function setFormOffer(id, offerId) {
  if (offerId != null && !getOffer(offerId)) throw new Error('Pick the offer it is for');
  if (!getForm(id)) throw new Error('Form not found');
  db.prepare('UPDATE forms SET offer_id = ? WHERE id = ?').run(offerId ?? null, String(id));
  return getForm(id);
}
export function removeForm(id) {
  if (!getForm(id)) return;
  db.transaction(() => {
    db.prepare('DELETE FROM form_rules WHERE form_id = ?').run(String(id));
    db.prepare('DELETE FROM form_answers WHERE form_id = ?').run(String(id));
    db.prepare('DELETE FROM forms WHERE id = ?').run(String(id));
  })();
}

// ---------- reading a form's questions ----------
// Tally's form layout lists each question's title followed by its options; the submissions list
// gives each question's id. Join the two by title so the rules screen can list every answer.
const plain = (html) => {
  const out = [];
  const walk = (o) => {
    if (typeof o === 'string') out.push(o);
    else if (Array.isArray(o)) {
      if (o.length && typeof o[0] === 'string') out.push(o[0]);
      else o.forEach(walk);
    }
  };
  walk(html);
  return out.join('').trim();
};
const OPTION_TYPES = new Set(['MULTIPLE_CHOICE_OPTION', 'CHECKBOX', 'MULTI_SELECT_OPTION', 'DROPDOWN_OPTION', 'RANKING_OPTION']);
function optionsByTitle(blocks = []) {
  const map = new Map();
  let title = null;
  for (const b of blocks) {
    const p = b.payload || {};
    if (b.type === 'TITLE') title = plain(p.safeHTMLSchema) || null;
    else if (OPTION_TYPES.has(b.type) && title) {
      if (!map.has(title)) map.set(title, []);
      if (p.text && !map.get(title).includes(p.text)) map.get(title).push(p.text);
    } else if (['PAGE_BREAK', 'FORM_TITLE', 'HEADING_1', 'HEADING_2', 'HEADING_3'].includes(b.type)) title = null;
  }
  return map;
}

// the hidden fields the booking link fills in (and typed fallbacks when someone opens it bare)
const CONTACT = { email: /^e-?mail( address)?$/i, phone: /^(phone|mobile|phone number|mobile number)$/i, name: /^(name|full name|your name)$/i };
function contactKey(q) {
  const t = String(q.title || '').trim();
  if (q.type === 'HIDDEN_FIELDS') for (const [k, re] of Object.entries(CONTACT)) if (re.test(t)) return { key: k, hidden: true };
  if (q.type === 'INPUT_EMAIL') return { key: 'email', hidden: false };
  if (q.type === 'INPUT_PHONE_NUMBER') return { key: 'phone', hidden: false };
  for (const [k, re] of Object.entries(CONTACT)) if (re.test(t)) return { key: k, hidden: q.type === 'HIDDEN_FIELDS' };
  return null;
}
const answerText = (a) => {
  if (a == null) return '';
  if (Array.isArray(a)) return a.map(answerText).filter(Boolean).join(', ');
  if (typeof a === 'object') return Object.values(a).map(answerText).filter(Boolean).join(', ');
  return String(a).trim();
};
const answerList = (a) => (Array.isArray(a) ? a.map(answerText).filter(Boolean) : answerText(a) ? [answerText(a)] : []);

// ---------- matching an answer to a call ----------
const words = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z\s'-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);

function findCall(row) {
  const calls = db
    .prepare(
      `SELECT id, prospect, title, email, phone, start FROM calls
       WHERE status != 'cancelled' ${row.offer_id ? 'AND offer_id = @offer' : ''} AND ${ownOffers()} AND start >= @from ORDER BY start`
    )
    .all({ offer: row.offer_id, from: new Date(Date.parse(row.submitted_at) - 21 * 864e5).toISOString() });
  const pk = phoneKey(row.phone);
  const em = row.email.toLowerCase();
  const nm = words(row.name);
  const tests = [
    ['phone', (c) => pk && phoneKey(c.phone) === pk],
    ['email', (c) => em && c.email?.toLowerCase() === em],
    // a name alone: every word they typed is in the call's name, and at least two words
    ['name', (c) => nm.length >= 2 && nm.every((w) => words(`${c.prospect} ${c.title}`).includes(w))]
  ];
  const sent = Date.parse(row.submitted_at);
  for (const [by, ok] of tests) {
    const hits = calls.filter(ok);
    if (!hits.length) continue;
    // the call it was sent for: the next one from a few hours before they filled it in, else their latest
    const next = hits.find((c) => Date.parse(c.start) >= sent - 6 * 3600e3);
    return { id: (next || hits.at(-1)).id, by };
  }
  return null;
}

/** Try again for answers with no call yet (the booking may reach the calendar after the form). */
export function rematchForms() {
  const rows = db.prepare(`SELECT * FROM form_answers WHERE call_id IS NULL AND ${myAnswers()}`).all();
  const set = db.prepare('UPDATE form_answers SET call_id = ?, matched_by = ? WHERE id = ?');
  let n = 0;
  for (const r of rows) {
    const hit = findCall(r);
    if (hit) set.run(hit.id, hit.by, r.id), n++;
  }
  return n;
}

// ---------- tags ----------
export const TAGS = {
  not: { label: 'Not qualified', tone: 'red' },
  check: { label: 'Check on the call', tone: 'yellow' },
  ok: { label: 'Qualified', tone: 'green' }
};
const rulesFor = (formId) => db.prepare('SELECT question_id, question, answer, tag FROM form_rules WHERE form_id = ?').all(String(formId));
export const listRules = (formId) => rulesFor(formId).map((r) => ({ questionId: r.question_id, question: r.question, answer: r.answer, tag: r.tag }));

function tagFor(formId, answers) {
  const rules = rulesFor(formId);
  if (!rules.length) return { tag: '', why: '' };
  const hit = { not: [], check: [] };
  for (const r of rules) {
    const a = answers.find((x) => x.id === r.question_id);
    if (a && a.list.some((v) => v.toLowerCase() === r.answer.toLowerCase())) hit[r.tag]?.push(r.answer);
  }
  if (hit.not.length) return { tag: 'not', why: hit.not.join(', ') };
  if (hit.check.length) return { tag: 'check', why: hit.check.join(', ') };
  return { tag: 'ok', why: '' };
}

export function saveRules(formId, rules) {
  const f = getForm(formId);
  if (!f) throw new Error('Form not found');
  const clean = (Array.isArray(rules) ? rules : [])
    .filter((r) => r && TAGS[r.tag] && r.tag !== 'ok' && r.questionId && r.answer)
    .map((r) => ({ q: String(r.questionId).slice(0, 40), question: String(r.question || '').slice(0, 300), a: String(r.answer).slice(0, 300), tag: r.tag }));
  db.transaction(() => {
    db.prepare('DELETE FROM form_rules WHERE form_id = ?').run(f.id);
    const add = db.prepare('INSERT OR REPLACE INTO form_rules(form_id, question_id, question, answer, tag) VALUES(?, ?, ?, ?, ?)');
    for (const r of clean) add.run(f.id, r.q, r.question, r.a, r.tag);
  })();
  retag(f.id);
  return listRules(f.id);
}
function retag(formId) {
  const set = db.prepare('UPDATE form_answers SET tag = ?, tag_why = ? WHERE id = ?');
  for (const r of db.prepare('SELECT id, answers FROM form_answers WHERE form_id = ?').all(formId)) {
    const t = tagFor(formId, JSON.parse(r.answers));
    set.run(t.tag, t.why, r.id);
  }
}

// ---------- fetching answers ----------
export async function checkForm(formId, { quiet = false } = {}) {
  const form = db.prepare(`SELECT * FROM forms WHERE id = ? AND ${ownRows()}`).get(String(formId));
  if (!form) throw new Error('Form not found');
  const added = [];
  try {
    const [layout, first] = await Promise.all([tally(`/forms/${form.id}`), tally(`/forms/${form.id}/submissions?page=1&limit=100`)]);
    const opts = optionsByTitle(layout.blocks);
    const questions = (first.questions || []).map((q) => ({ id: q.id, type: q.type, title: q.title || '', contact: contactKey(q)?.key || null, options: opts.get(String(q.title || '').trim()) || [] }));
    const known = new Set(db.prepare('SELECT id FROM form_answers WHERE form_id = ?').all(form.id).map((r) => r.id));
    const insert = db.prepare(
      `INSERT INTO form_answers(id, form_id, offer_id, submitted_at, name, email, phone, answers, call_id, matched_by, tag, tag_why, status, notified, created_at)
       VALUES(@id, @form_id, @offer_id, @submitted_at, @name, @email, @phone, @answers, @call_id, @matched_by, @tag, @tag_why, 'new', @notified, @now)`
    );
    let page = first;
    for (let p = 1; p <= 50; p++) {
      if (p > 1) page = await tally(`/forms/${form.id}/submissions?page=${p}&limit=100`);
      const qById = new Map((page.questions || first.questions || []).map((q) => [q.id, q]));
      for (const s of page.submissions || []) {
        if (known.has(s.id) || s.isCompleted === false) continue;
        const contact = { name: '', email: '', phone: '' };
        const answers = [];
        for (const resp of s.responses || []) {
          const q = qById.get(resp.questionId) || { id: resp.questionId, title: '', type: '' };
          const ck = contactKey(q);
          const text = answerText(resp.answer);
          if (ck) {
            // a hidden field wins over a typed one; a typed one fills a gap
            if (text && (ck.hidden || !contact[ck.key])) contact[ck.key] = text.slice(0, 200);
            if (ck.hidden) continue;
          }
          answers.push({ id: q.id, q: q.title || 'Question', type: q.type || '', a: text.slice(0, 4000), list: answerList(resp.answer).map((x) => x.slice(0, 300)) });
        }
        const row = { id: s.id, form_id: form.id, offer_id: form.offer_id, submitted_at: s.submittedAt || s.createdAt || new Date().toISOString(), ...contact };
        const hit = findCall(row);
        const t = tagFor(form.id, answers);
        insert.run({ ...row, answers: JSON.stringify(answers), call_id: hit?.id || null, matched_by: hit?.by || '', tag: t.tag, tag_why: t.why, notified: quiet ? 1 : 0, now: new Date().toISOString() });
        known.add(s.id);
        added.push(s.id);
      }
      if (!page.hasMore) break;
    }
    db.prepare('UPDATE forms SET name = ?, questions = ?, checked_at = ?, error = NULL WHERE id = ?').run(layout.name || form.name, JSON.stringify(questions), new Date().toISOString(), form.id);
  } catch (e) {
    db.prepare('UPDATE forms SET checked_at = ?, error = ? WHERE id = ?').run(new Date().toISOString(), String(e.message || e).slice(0, 300), form.id);
    throw e;
  }
  rematchForms();
  if (!quiet) await notifyNew();
  return added.length;
}

const running = new Map(); // user id -> the check in progress
/** Check the current user's forms. */
export function checkAllForms() {
  const who = currentUser();
  if (running.has(who)) return running.get(who);
  const job = (async () => {
    let added = 0;
    const errors = [];
    for (const f of db.prepare(`SELECT id FROM forms WHERE ${ownRows()}`).all()) {
      try {
        added += await checkForm(f.id);
      } catch (e) {
        errors.push(String(e.message || e));
      }
    }
    return { added, errors };
  })().finally(() => running.delete(who));
  running.set(who, job);
  return job;
}
/** Every account's forms, each as its owner (the timer). */
async function checkEveryone() {
  for (const u of db.prepare('SELECT DISTINCT f.user_id AS id FROM forms f JOIN users u ON u.id = f.user_id WHERE u.disabled = 0').all())
    await asUser(u.id, () => checkAllForms()).catch((e) => console.error('[forms] user', u.id, e));
}

let timer = null;
export function startForms() {
  if (timer || env.NO_SYNC) return;
  const tick = () => checkEveryone().catch((e) => console.error('[forms]', e));
  setTimeout(tick, 15000);
  timer = setInterval(tick, 3 * 60 * 1000);
  process.once('sveltekit:shutdown', () => clearInterval(timer));
}

// ---------- the answers ----------
export function shapeAnswer(r) {
  if (!r) return null;
  const call = r.call_id ? db.prepare(`SELECT id, prospect, start, status, offer_id FROM calls WHERE id = ? AND ${ownOffers()}`).get(r.call_id) : null;
  return {
    id: r.id,
    formId: r.form_id,
    offerId: r.offer_id,
    submittedAt: r.submitted_at,
    name: r.name,
    email: r.email,
    phone: r.phone,
    answers: JSON.parse(r.answers || '[]'),
    tag: r.tag,
    tagWhy: r.tag_why,
    status: r.status,
    matchedBy: r.matched_by,
    call: call && { id: call.id, prospect: call.prospect, start: call.start, cancelled: call.status === 'cancelled' }
  };
}
export const getAnswer = (id) => shapeAnswer(db.prepare(`SELECT * FROM form_answers WHERE id = ? AND ${myAnswers()}`).get(String(id)));

/** To review (new) and not matched to a call, for one offer (or all). */
export function answersInbox(offerId) {
  const w = offerId == null ? '' : 'AND (offer_id = @o OR offer_id IS NULL)';
  const rows = db.prepare(`SELECT * FROM form_answers WHERE (status = 'new' OR call_id IS NULL) ${w} AND ${myAnswers()} ORDER BY submitted_at DESC LIMIT 200`).all({ o: offerId });
  return rows.map(shapeAnswer);
}
export const newAnswerCount = (offerId) =>
  db.prepare(`SELECT count(*) n FROM form_answers WHERE status = 'new' AND ${myAnswers()} ${offerId == null ? '' : 'AND (offer_id = ? OR offer_id IS NULL)'}`).get(...(offerId == null ? [] : [offerId])).n;

export function updateAnswer(id, patch) {
  const cur = db.prepare(`SELECT * FROM form_answers WHERE id = ? AND ${myAnswers()}`).get(String(id));
  if (!cur) throw new Error('Form answer not found');
  if ('status' in patch) {
    if (!['new', 'reviewed'].includes(patch.status)) throw new Error('Status must be new or reviewed');
    db.prepare('UPDATE form_answers SET status = ? WHERE id = ?').run(patch.status, cur.id);
  }
  if ('callId' in patch) {
    if (patch.callId == null) db.prepare("UPDATE form_answers SET call_id = NULL, matched_by = 'none' WHERE id = ?").run(cur.id);
    else {
      const c = db.prepare(`SELECT id FROM calls WHERE id = ? AND ${ownOffers()}`).get(String(patch.callId));
      if (!c) throw new Error('Call not found');
      db.prepare("UPDATE form_answers SET call_id = ?, matched_by = 'manual' WHERE id = ?").run(c.id, cur.id);
    }
  }
  return getAnswer(cur.id);
}

// ---------- telling you ----------
export const alertEmail = () => getSettings()['forms.alertEmail'] || '';
export function setAlertEmail(email) {
  const e = String(email || '').trim();
  if (e && !mailAccounts().some((a) => a.email === e)) throw new Error('Pick one of your connected email accounts');
  setSetting('forms.alertEmail', e);
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const linkFor = (a) => (a.call ? `${appUrl()}/calls/${encodeURIComponent(a.call.id)}` : `${appUrl()}/reporting/bookings#forms`);

function message(a) {
  const who = a.name || a.call?.prospect || a.email || 'Someone';
  const tag = TAGS[a.tag]?.label || '';
  const when = a.call ? `Call ${niceWhen(a.call.start)}` : 'Not matched to a call yet';
  return {
    title: `Form in: ${who}${tag ? ` · ${tag}` : ''}`,
    body: [a.tagWhy, when].filter(Boolean).join(' · '),
    url: linkFor(a).replace(appUrl(), '') || '/reporting/bookings',
    tag: `form-${a.id}`
  };
}

async function emailAlert(a, to) {
  const m = message(a);
  const rows = a.answers.map((x) => `<tr><td style="padding:6px 10px 6px 0;color:#555;vertical-align:top">${esc(x.q)}</td><td style="padding:6px 0;font-weight:600">${esc(x.a) || '<span style="color:#999">No answer</span>'}</td></tr>`).join('');
  const html = `<div style="font-family:system-ui,sans-serif;font-size:14px;color:#111">
<p style="font-size:16px;font-weight:700;margin:0 0 4px">${esc(m.title)}</p>
<p style="margin:0 0 14px;color:#555">${esc(m.body)}</p>
<table style="border-collapse:collapse">${rows}</table>
${appUrl() ? `<p style="margin-top:16px"><a href="${esc(linkFor(a))}">Open it in Closer Desk</a></p>` : ''}</div>`;
  const text = `${m.title}\n${m.body}\n\n${a.answers.map((x) => `${x.q}\n  ${x.a || 'No answer'}`).join('\n\n')}${appUrl() ? `\n\nOpen it: ${linkFor(a)}` : ''}`;
  const subject = `Pre-call form: ${m.title.replace(/^Form in: /, '')}`;
  // test switch shared with automations: nothing leaves the server, it's logged instead
  if (env.AUTOMATION_MAIL_STUB === '1') return console.log(`[forms] STUB would email "${subject}" to ${to}\n${text}`);
  await sendMail({ from: to, to, subject, html, text });
}

async function notifyNew() {
  const rows = db.prepare(`SELECT * FROM form_answers WHERE notified = 0 AND ${myAnswers()} ORDER BY submitted_at`).all();
  const to = alertEmail();
  for (const r of rows) {
    db.prepare('UPDATE form_answers SET notified = 1 WHERE id = ?').run(r.id); // once only, even if sending fails
    const a = shapeAnswer(r);
    await pushAll(message(a)).catch((e) => console.error('[forms push]', e.message));
    if (to) await emailAlert(a, to).catch((e) => console.error('[forms email]', e.message));
  }
}

/** A made-up answer through the same notification and email, from Settings. */
export async function testAlert() {
  const a = {
    id: 'test',
    name: 'Test Person',
    call: null,
    tag: 'check',
    tagWhy: "I'd need a payment plan",
    answers: [
      { q: 'What would you be comfortable investing?', a: "I'd need a payment plan" },
      { q: 'When are you hoping to get started?', a: 'As soon as possible' }
    ]
  };
  const pushed = await pushAll({ ...message(a), title: 'Test: ' + message(a).title, url: '/settings' });
  const to = alertEmail();
  if (to) await emailAlert(a, to);
  return { pushed, emailed: to || null };
}

/** The link to send someone, with their details in the hidden fields so the answer finds their call. */
export function formLink(formId, { email = '', phone = '', name = '' } = {}) {
  const u = new URL(`https://tally.so/r/${formId}`);
  if (email) u.searchParams.set('email', email);
  if (phone) u.searchParams.set('phone', phone);
  if (name) u.searchParams.set('name', name);
  return u.toString();
}
