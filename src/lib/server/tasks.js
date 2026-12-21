import { db, asUser, currentUser, getSettings, atFrom, updateColdLead, updateCall, cleanTime } from './db.js';
import { pushAll } from './push.js';
import { dayKey, addDays } from '../time.js';
import { parseHours, parseBlocks, blocksOn, toMin } from '../hours.js';

/**
 * Tasks you set yourself, on a lead ("send them the assessment email") or on their own. Each one
 * reminds you once, on the page and as a notification on your browsers and phones:
 * - 'time': at the date and time you picked
 * - 'admin': when your next admin block starts (Settings > Business hours > Your day plan), on or after
 *   the day you picked. Set during an admin block, it's due straight away. With no admin block in the
 *   next two weeks, it's due when your business hours start that day.
 * - 'day': when your business hours start that day
 * The reminder time is worked out from your plan as it is now, so moving a block moves its tasks.
 *
 * Callbacks set for a day with no time aren't on the calendar: they show here as a task for that day
 * ("Call back Amy"), due when your business hours start, until you log what happened on the lead.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const KINDS = ['admin', 'time', 'day'];

const uid = () => {
  const u = currentUser();
  if (u == null) throw new Error('Not signed in');
  return u;
};

/** When a task reminds you (ISO), from your settings as they are now. Call inside asUser. */
export function remindAt(t, now = Date.now()) {
  const s = getSettings();
  const tz = s.timezone;
  const hours = parseHours(s['calendar.hours']);
  if (t.at_kind === 'time' && TIME.test(t.due_time || '')) return atFrom(t.due_date, t.due_time);
  if (t.at_kind === 'admin') {
    const blocks = parseBlocks(s['calendar.blocks']).filter((b) => b.kind === 'admin');
    if (blocks.length) {
      for (let i = 0; i < 14; i++) {
        const day = addDays(t.due_date, i);
        for (const b of blocksOn(blocks, day)) {
          // an admin block that hasn't ended: its start (already started means now)
          if (Date.parse(atFrom(day, b.end)) > now) return atFrom(day, b.start);
        }
      }
    }
  }
  return atFrom(t.due_date, hours.start);
}

const leadName = (r) => r.lead_contact || r.lead_business || r.lead_phone || '';
const SELECT = `SELECT t.*, l.contact AS lead_contact, l.business AS lead_business, l.phone AS lead_phone
  FROM lead_tasks t LEFT JOIN leads l ON l.id = t.lead_id`;

function shape(r, now = Date.now()) {
  const at = remindAt(r, now);
  return {
    id: r.id,
    leadId: r.lead_id,
    offerId: r.offer_id,
    lead: r.lead_id ? leadName(r) : '',
    title: r.title,
    note: r.note,
    when: r.at_kind,
    date: r.due_date,
    time: r.due_time,
    remindAt: at,
    due: Date.parse(at) <= now,
    notified: !!r.notified_at,
    done: !!r.done_at,
    doneAt: r.done_at
  };
}

/** Callbacks with a day and no time (latest outcome on the lead, no booked call), from a month back to a month ahead. */
export function timelessCallbacks(now = Date.now()) {
  const userId = uid();
  const s = getSettings();
  const today = dayKey(now, s.timezone);
  const start = parseHours(s['calendar.hours']).start;
  const leads = db
    .prepare(
      `SELECT l.id, l.offer_id, l.contact, l.business, l.phone, l.follow_up FROM leads l JOIN offers o ON o.id = l.offer_id LEFT JOIN calls c ON c.id = l.call_id
       WHERE o.user_id = ? AND l.follow_up BETWEEN ? AND ? AND (l.call_id IS NULL OR c.id IS NULL OR c.status = 'cancelled')`
    )
    .all(userId, addDays(today, -30), addDays(today, 30));
  const latest = db.prepare(
    `SELECT outcome, reason, note, cb_time FROM lead_dials WHERE lead_id = ? AND label = '' AND outcome IS NOT NULL AND outcome != ''
     ORDER BY (date IS NULL), at DESC, id DESC LIMIT 1`
  );
  const out = [];
  const ticked = new Set(db.prepare('SELECT key FROM callback_done WHERE user_id = ?').all(userId).map((r) => r.key));
  for (const l of leads) {
    const d = latest.get(l.id);
    if (d?.outcome !== 'callback' || d.cb_time || ticked.has(`lead:${l.id}:${l.follow_up}`)) continue;
    const name = l.contact || l.business || l.phone || 'lead';
    const at = atFrom(l.follow_up, start);
    out.push({ id: `cb-${l.id}`, leadId: l.id, offerId: l.offer_id, lead: name, title: `Call back ${name}`, note: [d.reason, d.note].filter(Boolean).join(' · '), when: 'day', date: l.follow_up, time: null, remindAt: at, due: Date.parse(at) <= now, notified: false, done: false, callback: true });
  }
  // closing calls marked "callback" (until you book or log the next call): these aren't on your
  // calendar, so they're tasks for their day, at their time if one was given
  const calls = db
    .prepare(
      `SELECT c.id, c.offer_id, c.prospect, c.callback_date, c.callback_time, (SELECT l.id FROM leads l WHERE l.call_id = c.id LIMIT 1) AS lead_id
       FROM calls c JOIN offers o ON o.id = c.offer_id
       WHERE o.user_id = ? AND c.outcome = 'callback' AND c.callback_date BETWEEN ? AND ?`
    )
    .all(userId, addDays(today, -30), addDays(today, 30));
  for (const c of calls) {
    if (ticked.has(`call:${c.id}:${c.callback_date}`)) continue;
    if (c.lead_id && out.some((t) => t.leadId === c.lead_id)) continue;
    const name = c.prospect || 'them';
    const time = cleanTime(c.callback_time);
    const at = atFrom(c.callback_date, time || start);
    out.push({ id: `cc-${c.id}`, leadId: c.lead_id, offerId: c.offer_id, lead: name, title: `Call back ${name}`, note: 'After your sales call', when: time ? 'time' : 'day', date: c.callback_date, time, remindAt: at, due: Date.parse(at) <= now, notified: false, done: false, callback: true });
  }
  return out;
}

/** Your tasks: on one lead (open first, then done), or every open one (with timeless callbacks). */
export function listTasks({ leadId = null, open = false } = {}) {
  const userId = uid();
  const rows = leadId
    ? db.prepare(`${SELECT} WHERE t.user_id = ? AND t.lead_id = ? ORDER BY (t.done_at IS NOT NULL), t.done_at DESC, t.due_date, t.id`).all(userId, Number(leadId))
    : db.prepare(`${SELECT} WHERE t.user_id = ? ${open ? 'AND t.done_at IS NULL' : ''} ORDER BY t.due_date, t.id`).all(userId);
  const now = Date.now();
  const list = rows.map((r) => shape(r, now));
  // callbacks with a day and no time show as tasks: everywhere, and on their own lead
  if (!leadId && open) list.push(...timelessCallbacks(now));
  if (leadId) list.push(...timelessCallbacks(now).filter((t) => t.leadId === Number(leadId)));
  return list.sort((a, b) => a.done - b.done || (a.done ? 0 : a.remindAt.localeCompare(b.remindAt)));
}

/** Tasks that have reminded you and aren't done (the alert on every page; callbacks stay on Today). */
export const dueTasks = () => listTasks({ open: true }).filter((t) => t.due && !t.callback);

function clean(b) {
  const title = String(b.title || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  if (!title) throw new Error('Say what the task is');
  const when = KINDS.includes(b.when) ? b.when : 'admin';
  const today = dayKey(Date.now(), getSettings().timezone);
  const date = DATE.test(b.date || '') ? b.date : today;
  if (when === 'time' && !TIME.test(b.time || '')) throw new Error('Pick a time for the reminder');
  return { title, note: String(b.note || '').slice(0, 2000), when, date, time: when === 'time' ? b.time : null };
}

/** Make or change one: { id?, leadId?, title, note, when, date, time }. */
export function saveTask(b, offerId = null) {
  const userId = uid();
  const f = clean(b);
  if (b.id) {
    const n = db
      .prepare('UPDATE lead_tasks SET title = ?, note = ?, at_kind = ?, due_date = ?, due_time = ?, notified_at = NULL WHERE id = ? AND user_id = ?')
      .run(f.title, f.note, f.when, f.date, f.time, Number(b.id), userId).changes;
    if (!n) throw new Error('Task not found');
    return getTask(b.id);
  }
  let leadId = null;
  let offer = offerId;
  if (b.leadId) {
    const l = db.prepare('SELECT l.id, l.offer_id FROM leads l JOIN offers o ON o.id = l.offer_id WHERE l.id = ? AND o.user_id = ?').get(Number(b.leadId), userId);
    if (!l) throw new Error('Lead not found');
    leadId = l.id;
    offer = l.offer_id;
  }
  const id = db
    .prepare('INSERT INTO lead_tasks(user_id, offer_id, lead_id, title, note, due_date, due_time, at_kind, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, offer, leadId, f.title, f.note, f.date, f.time, f.when, new Date().toISOString()).lastInsertRowid;
  return getTask(id);
}

export function getTask(id) {
  const r = db.prepare(`${SELECT} WHERE t.id = ? AND t.user_id = ?`).get(Number(id), uid());
  return r ? shape(r) : null;
}

/** Tick off a callback shown as a task ('cb-<lead>' / 'cc-<call>') for the day it's set for. */
function callbackDone(id) {
  const userId = uid();
  const t = timelessCallbacks().find((x) => x.id === id);
  if (!t) throw new Error('That callback is already done or gone');
  const key = id.startsWith('cb-') ? `lead:${t.leadId}:${t.date}` : `call:${id.slice(3)}:${t.date}`;
  db.prepare('INSERT OR IGNORE INTO callback_done(user_id, key, at) VALUES(?, ?, ?)').run(userId, key, new Date().toISOString());
  return { ...t, done: true };
}

/**
 * Move a task or a callback to another day (and maybe a time). A callback given a time goes on your
 * calendar like any timed callback; a task given a time reminds you then.
 */
export function reschedule(id, date, time) {
  if (!DATE.test(date || '')) throw new Error('Pick the new day');
  const t = TIME.test(time || '') ? time : null;
  const sid = String(id);
  if (sid.startsWith('cb-')) {
    const leadId = Number(sid.slice(3));
    const l = db.prepare('SELECT l.id, l.offer_id FROM leads l JOIN offers o ON o.id = l.offer_id WHERE l.id = ? AND o.user_id = ?').get(leadId, uid());
    if (!l) throw new Error('Lead not found');
    updateColdLead(l.offer_id, l.id, { followUp: date });
    const d = db.prepare("SELECT id FROM lead_dials WHERE lead_id = ? AND label = '' AND outcome = 'callback' ORDER BY (date IS NULL), at DESC, id DESC LIMIT 1").get(l.id);
    if (d) db.prepare('UPDATE lead_dials SET cb_time = ? WHERE id = ?').run(cleanTime(t), d.id);
    return { leadId: l.id, calendar: !!t };
  }
  if (sid.startsWith('cc-')) {
    updateCall(sid.slice(3), { callbackDate: date, callbackTime: t || '' });
    return { calendar: false };
  }
  const row = db.prepare('SELECT at_kind FROM lead_tasks WHERE id = ? AND user_id = ?').get(Number(id), uid());
  if (!row) throw new Error('Task not found');
  const kind = t ? 'time' : row.at_kind === 'time' ? 'day' : row.at_kind;
  db.prepare('UPDATE lead_tasks SET due_date = ?, due_time = ?, at_kind = ?, notified_at = NULL, done_at = NULL WHERE id = ?').run(date, t, kind, Number(id));
  return { task: getTask(id) };
}

/** Done tasks from the last two weeks (the Tasks page). */
export function recentDone() {
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  return db.prepare(`${SELECT} WHERE t.user_id = ? AND t.done_at >= ? ORDER BY t.done_at DESC LIMIT 100`).all(uid(), since).map((r) => shape(r));
}

export function setDone(id, done) {
  if (/^c[bc]-/.test(String(id))) {
    if (!done) throw new Error('Set the callback again on the lead');
    return callbackDone(String(id));
  }
  const n = db.prepare('UPDATE lead_tasks SET done_at = ? WHERE id = ? AND user_id = ?').run(done ? new Date().toISOString() : null, Number(id), uid()).changes;
  if (!n) throw new Error('Task not found');
  return getTask(id);
}

export function deleteTask(id) {
  if (!db.prepare('DELETE FROM lead_tasks WHERE id = ? AND user_id = ?').run(Number(id), uid()).changes) throw new Error('Task not found');
}

// ---------- reminders ----------

/** Remind once for every task whose time has come. Returns how many reminded. */
export async function remindTick(now = Date.now()) {
  let sent = 0;
  const users = db.prepare('SELECT DISTINCT user_id FROM lead_tasks WHERE done_at IS NULL AND notified_at IS NULL').all();
  for (const { user_id } of users) {
    await asUser(user_id, async () => {
      const due = db
        .prepare(`${SELECT} WHERE t.user_id = ? AND t.done_at IS NULL AND t.notified_at IS NULL`)
        .all(user_id)
        .filter((r) => Date.parse(remindAt(r, now)) <= now);
      for (const r of due) {
        // claim it first, so two ticks never remind twice
        if (!db.prepare('UPDATE lead_tasks SET notified_at = ? WHERE id = ? AND notified_at IS NULL').run(new Date(now).toISOString(), r.id).changes) continue;
        sent++;
        const who = r.lead_id ? leadName(r) : '';
        await pushAll({
          title: `To do: ${r.title}`,
          body: [who, r.note].filter(Boolean).join(' · ').slice(0, 180) || 'From your tasks in Closer Desk',
          url: r.lead_id ? `/leads/${r.lead_id}?offer=${r.offer_id}` : '/dashboard',
          tag: `task-${r.id}`
        }).catch((e) => console.error('[tasks] push', e.message));
      }
    });
  }
  return sent;
}

let timer = null;
export function startTaskReminders() {
  if (timer || process.env.NO_AUTOMATIONS) return;
  timer = setInterval(() => remindTick().catch((e) => console.error('[tasks]', e.message)), 60e3);
}
