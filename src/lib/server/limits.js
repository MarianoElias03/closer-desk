import { db, ownerId } from './db.js';

/**
 * Per-account limits on what costs the server money or disk: recordings stored, and hours transcribed
 * each month (transcripts run on the server's own transcription key). The server owner has no limits.
 * LIMIT_STORAGE_GB (default 5) and LIMIT_TRANSCRIBE_HOURS (default 10, per calendar month); 0 = no limit.
 */
const num = (v, d) => (v === undefined || v === '' ? d : Math.max(0, Number(v) || 0));
export const storageLimit = () => num(process.env.LIMIT_STORAGE_GB, 5) * 1024 ** 3;
export const transcribeLimit = () => num(process.env.LIMIT_TRANSCRIBE_HOURS, 10) * 3600;

const unlimited = (userId) => userId == null || Number(userId) === ownerId();

/** Who owns the call a file is on. */
// a recording sits on a call, or on a call in a lead's history ("dial:<id>")
export const ownerOfCall = (callId) =>
  /^tpl:\d+$/.test(String(callId))
    ? (db.prepare('SELECT user_id AS u FROM email_templates WHERE id = ?').get(Number(String(callId).slice(4)))?.u ?? null)
    : /^dial:\d+$/.test(String(callId))
    ? (db.prepare('SELECT o.user_id AS u FROM lead_dials d JOIN leads l ON l.id = d.lead_id JOIN offers o ON o.id = l.offer_id WHERE d.id = ?').get(Number(String(callId).slice(5)))?.u ?? null)
    : (db.prepare('SELECT o.user_id AS u FROM calls c JOIN offers o ON o.id = c.offer_id WHERE c.id = ?').get(String(callId))?.u ?? null);

const myFiles = (userId) =>
  `(call_id IN (SELECT c.id FROM calls c JOIN offers o ON o.id = c.offer_id WHERE o.user_id = ${Number(userId)})
    OR call_id IN (SELECT 'dial:' || d.id FROM lead_dials d JOIN leads l ON l.id = d.lead_id JOIN offers o ON o.id = l.offer_id WHERE o.user_id = ${Number(userId)})
    OR call_id IN (SELECT 'tpl:' || t.id FROM email_templates t WHERE t.user_id = ${Number(userId)}))`;

export const storageUsed = (userId) => db.prepare(`SELECT COALESCE(sum(size), 0) AS n FROM call_files WHERE ${myFiles(userId)}`).get().n;

const monthStart = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
};
export const transcribedThisMonth = (userId) =>
  db.prepare(`SELECT COALESCE(sum(tr_seconds), 0) AS n FROM call_files WHERE tr_status = 'done' AND tr_at >= ? AND ${myFiles(userId)}`).get(monthStart()).n;

const gb = (b) => `${Math.round((b / 1024 ** 3) * 10) / 10} GB`;
const hours = (s) => `${Math.round((s / 3600) * 10) / 10} hours`;

/** Refuse an upload that would take the account over its storage. */
export function checkStorage(userId, adding) {
  if (unlimited(userId) || !storageLimit()) return;
  const used = storageUsed(userId);
  if (used + (adding || 0) > storageLimit())
    throw new Error(`That would go over your ${gb(storageLimit())} of recordings (${gb(used)} used). Remove old recordings to make room.`);
}

/** Refuse a transcript that would take the account over this month's hours. seconds: its length (0 = just check). */
export function checkTranscribe(userId, seconds = 0) {
  if (unlimited(userId) || !transcribeLimit()) return;
  const used = transcribedThisMonth(userId);
  if (used + seconds > transcribeLimit())
    throw new Error(`That would go over your ${hours(transcribeLimit())} of transcripts this month (${hours(used)} used). It resets on the 1st.`);
}

/** For the admin console: what an account has used. */
export function usage(userId) {
  return {
    storage: storageUsed(userId),
    storageLimit: unlimited(userId) ? 0 : storageLimit(),
    transcribed: transcribedThisMonth(userId),
    transcribeLimit: unlimited(userId) ? 0 : transcribeLimit()
  };
}
