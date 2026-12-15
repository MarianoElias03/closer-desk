import { error } from '@sveltejs/kit';
import { db, getSettings } from '$lib/server/db.js';
import { listFiles } from '$lib/server/callFiles.js';
import { transcribeOn } from '$lib/server/transcribe.js';
import { reviewOf, getFlow } from '$lib/server/reviews.js';
import { leadName } from '$lib/leads.js';

// A call in a lead's history on its own page: its recordings with transcripts, and (marked as a closing
// call) a review against your closer flow. The guard has checked the lead and the call are yours.
export function load({ params }) {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(Number(params.id));
  const d = db.prepare('SELECT * FROM lead_dials WHERE id = ? AND lead_id = ?').get(Number(params.dialId), Number(params.id));
  if (!lead || !d) error(404, 'Not found');
  return {
    lead: { id: lead.id, name: leadName(lead), phone: lead.phone, business: lead.business, contact: lead.contact },
    call: { id: d.id, at: d.at, dated: !!d.date, outcome: d.outcome, label: d.label, reason: d.reason || '', note: d.note, channel: d.channel, type: d.call_type === 'closing' ? 'closing' : 'sdr' },
    files: listFiles(`dial:${d.id}`),
    transcripts: transcribeOn(),
    review: reviewOf(`dial:${d.id}`),
    flow: (getFlow()?.phases || []).map((p) => ({ key: p.key, goal: p.goal, steps: p.steps })),
    tz: getSettings().timezone
  };
}
