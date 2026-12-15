import { json, error } from '@sveltejs/kit';
import { getCall, updateCall, deleteManualCall, closeDayFromCalls, getSettings, relatedCalls, leadForPerson } from '$lib/server/db.js';
import { dayKey } from '$lib/time.js';
import { removeFilesFor } from '$lib/server/callFiles.js';
import { forgetCall } from '$lib/server/callShare.js';

// a call's outcome, cash or offer feeds that day's Closing numbers
const touched = (c) => c && [c.offerId, dayKey(c.start, getSettings().timezone)];
function refresh(...calls) {
  const seen = new Set();
  for (const t of calls.map(touched).filter(Boolean)) {
    const k = t.join('|');
    if (!seen.has(k)) seen.add(k) && closeDayFromCalls(...t);
  }
}

// the call for the quick side panel: the call, their other calls, and their lead (the guard has checked it's yours)
export function GET({ params }) {
  const call = getCall(params.id);
  if (!call) error(404, 'Call not found');
  const leadId = call.leadId ?? leadForPerson(call.offerId, { phone: call.phone, email: call.email, name: call.prospect })?.id ?? null;
  return json({ call, related: relatedCalls(call), leadId, tz: getSettings().timezone });
}
export async function PATCH({ params, request }) {
  const before = getCall(params.id);
  if (!before) error(404, 'Call not found');
  const patch = await request.json();
  let call;
  try {
    call = updateCall(params.id, patch);
  } catch (e) {
    error(400, e.message);
  }
  if (['outcome', 'cash', 'offerId'].some((k) => k in patch)) refresh(before, call);
  return json({ call });
}
export async function DELETE({ params }) {
  const before = getCall(params.id);
  deleteManualCall(params.id);
  if (before && !getCall(params.id)) {
    removeFilesFor(params.id);
    forgetCall(params.id);
    refresh(before);
  }
  return json({ ok: true });
}
