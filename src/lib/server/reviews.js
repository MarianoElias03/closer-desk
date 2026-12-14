// Call reviews: each closing call scored phase by phase against your closer flow, with a note per
// phase, what went well and what to fix. The flow itself (its steps and your toolbox) is kept in
// settings so your training material stays in your database, not in the code.
import { db, getSettings, setSetting } from './db.js';
import { ALL, overall } from '$lib/closerFlow.js';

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
function clean(r) {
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
  if (!db.prepare('SELECT 1 FROM calls WHERE id = ?').get(callId)) throw new Error('Call not found');
  const c = clean(r);
  if (!Object.keys(c.scores).length) throw new Error('A review needs at least one score');
  db.prepare(
    `INSERT INTO call_reviews(call_id, scores, notes, summary, wins, fixes, reviewer, reviewed_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(call_id) DO UPDATE SET scores = excluded.scores, notes = excluded.notes, summary = excluded.summary,
       wins = excluded.wins, fixes = excluded.fixes, reviewer = excluded.reviewer, reviewed_at = excluded.reviewed_at`
  ).run(callId, JSON.stringify(c.scores), JSON.stringify(c.notes), c.summary, JSON.stringify(c.wins), JSON.stringify(c.fixes), c.reviewer, new Date().toISOString());
  return c;
}
export const removeReview = (callId) => db.prepare('DELETE FROM call_reviews WHERE call_id = ?').run(callId).changes;

/** Reviewed calls of an offer, newest call first. */
export function reviewsFor(offerId) {
  return db
    .prepare(
      `SELECT c.id, c.prospect, c.start, c.outcome, c.sub_outcome, cr.scores, cr.summary
         FROM call_reviews cr JOIN calls c ON c.id = cr.call_id
        WHERE c.offer_id = ? ORDER BY c.start DESC`
    )
    .all(offerId)
    .map((r) => {
      let scores = {};
      try {
        scores = JSON.parse(r.scores);
      } catch {}
      return { id: r.id, prospect: r.prospect, start: r.start, outcome: r.outcome, subOutcome: r.sub_outcome || '', summary: r.summary, scores, overall: overall(scores) };
    });
}
