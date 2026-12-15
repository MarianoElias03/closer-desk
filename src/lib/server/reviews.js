// Call reviews: each closing call scored phase by phase against your closer flow, with a note per
// phase, what went well and what to fix. The flow itself (its steps and your toolbox) is kept in
// settings so your training material stays in your database, not in the code.
import { db, getSettings, setSetting, getCall } from './db.js';
import { ALL, overall } from '../closerFlow.js';

const str = (v, max = 4000) => String(v ?? '').trim().slice(0, max);
const list = (v, max = 12) => (Array.isArray(v) ? v.map((x) => str(x, 600)).filter(Boolean).slice(0, max) : []);

// ---------- the flow ----------
/** { phases: [{ key, goal, steps: [text] }], toolbox: [{ title, items: [{ title, text, note }] }] } */
export function getFlow() {
  try {
    return JSON.parse(getSettings().closerFlow || 'null');
  } catch {
    return null;
  }
}
export function setFlow(flow) {
  const phases = (Array.isArray(flow?.phases) ? flow.phases : [])
    .filter((p) => ALL.some((a) => a.key === p?.key))
    .map((p) => ({ key: p.key, goal: str(p.goal, 300), steps: list(p.steps, 40) }));
  const toolbox = (Array.isArray(flow?.toolbox) ? flow.toolbox : []).slice(0, 20).map((s) => ({
    title: str(s?.title, 80),
    items: (Array.isArray(s?.items) ? s.items : []).slice(0, 60).map((i) => ({ title: str(i?.title, 120), text: str(i?.text, 1500), note: str(i?.note, 300) }))
  }));
  const out = { phases, toolbox };
  setSetting('closerFlow', JSON.stringify(out));
  return out;
}

// ---------- reviews ----------
export function clean(r) {
  const scores = {};
  const notes = {};
  for (const p of ALL) {
    const s = Number(r?.scores?.[p.key]);
    if (r?.scores?.[p.key] != null && Number.isFinite(s)) scores[p.key] = Math.max(0, Math.min(10, Math.round(s * 2) / 2));
    if (r?.notes?.[p.key]) notes[p.key] = str(r.notes[p.key], 1500);
  }
  return { scores, notes, summary: str(r?.summary, 2000), wins: list(r?.wins), fixes: list(r?.fixes), reviewer: str(r?.reviewer, 60) };
}

export function saveReview(callId, r) {
  if (!getCall(callId)) throw new Error('Call not found');
  const c = clean(r);
  if (!Object.keys(c.scores).length) throw new Error('A review needs at least one score');
  db.prepare(
    `INSERT INTO call_reviews(call_id, scores, notes, summary, wins, fixes, reviewer, reviewed_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(call_id) DO UPDATE SET scores = excluded.scores, notes = excluded.notes, summary = excluded.summary,
       wins = excluded.wins, fixes = excluded.fixes, reviewer = excluded.reviewer, reviewed_at = excluded.reviewed_at`
  ).run(callId, JSON.stringify(c.scores), JSON.stringify(c.notes), c.summary, JSON.stringify(c.wins), JSON.stringify(c.fixes), c.reviewer, new Date().toISOString());
  return c;
}
/** A review of a call in a lead's history (one marked as a closing call), kept as 'dial:<id>'. */
export function saveDialReview(dialId, r) {
  const c = clean(r);
  if (!Object.keys(c.scores).length) throw new Error('A review needs at least one score');
  db.prepare(
    `INSERT INTO call_reviews(call_id, scores, notes, summary, wins, fixes, reviewer, reviewed_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(call_id) DO UPDATE SET scores = excluded.scores, notes = excluded.notes, summary = excluded.summary,
       wins = excluded.wins, fixes = excluded.fixes, reviewer = excluded.reviewer, reviewed_at = excluded.reviewed_at`
  ).run(`dial:${Number(dialId)}`, JSON.stringify(c.scores), JSON.stringify(c.notes), c.summary, JSON.stringify(c.wins), JSON.stringify(c.fixes), c.reviewer, new Date().toISOString());
  return c;
}
export const removeDialReview = (dialId) => db.prepare('DELETE FROM call_reviews WHERE call_id = ?').run(`dial:${Number(dialId)}`).changes;
/** A review as the page shows it, or null. */
export function reviewOf(key) {
  const r = db.prepare('SELECT * FROM call_reviews WHERE call_id = ?').get(String(key));
  if (!r) return null;
  const j = (v, d) => {
    try {
      return JSON.parse(v);
    } catch {
      return d;
    }
  };
  return { scores: j(r.scores, {}), notes: j(r.notes, {}), summary: r.summary, wins: j(r.wins, []), fixes: j(r.fixes, []), reviewer: r.reviewer, reviewedAt: r.reviewed_at };
}
export const removeReview = (callId) => (getCall(callId) ? db.prepare('DELETE FROM call_reviews WHERE call_id = ?').run(callId).changes : 0);

/** Reviewed calls of an offer, newest call first. */
export function reviewsFor(offerId) {
  return db
    .prepare(
      `SELECT c.id, c.prospect, c.start, c.outcome, c.sub_outcome, cr.scores, cr.summary, NULL AS lead_id
         FROM call_reviews cr JOIN calls c ON c.id = cr.call_id
        WHERE c.offer_id = ? AND c.call_type != 'sdr'
       UNION ALL
       SELECT cr.call_id AS id, COALESCE(NULLIF(l.contact, ''), l.business, 'Lead') AS prospect, d.at AS start, 'pending' AS outcome, d.label AS sub_outcome, cr.scores, cr.summary, l.id AS lead_id
         FROM call_reviews cr JOIN lead_dials d ON cr.call_id = 'dial:' || d.id JOIN leads l ON l.id = d.lead_id
        WHERE l.offer_id = ? AND d.call_type = 'closing'
        ORDER BY start DESC`
    )
    .all(offerId, offerId)
    .map((r) => {
      let scores = {};
      try {
        scores = JSON.parse(r.scores);
      } catch {}
      return { id: r.id, href: r.lead_id ? `/leads/${r.lead_id}/calls/${String(r.id).slice(5)}` : `/calls/${encodeURIComponent(r.id)}`, prospect: r.prospect, start: r.start, outcome: r.outcome, subOutcome: r.sub_outcome || '', summary: r.summary, scores, overall: overall(scores) };
    });
}
