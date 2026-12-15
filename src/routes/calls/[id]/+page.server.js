import { error } from '@sveltejs/kit';
import { getCall, getSettings, unlinkedRecordings, relatedCalls, leadForPerson } from '$lib/server/db.js';
import { formForOffer } from '$lib/server/forms.js';
import { shareFor, callTeams, notesFor, guestReviewsFor } from '$lib/server/callShare.js';
import { listFiles } from '$lib/server/callFiles.js';
import { newFeedbackOn } from '$lib/server/feedback.js';
import { getFlow } from '$lib/server/reviews.js';

// One call on its own page: recordings with their transcripts and notes, the review, everything you can
// change, and who it's shared with. The guard has checked it's yours.
export function load({ params, url, locals }) {
  const call = getCall(params.id);
  if (!call) error(404, 'Call not found');
  const f = formForOffer(call.offerId);
  // the recording this page shows (?r=2 is the second); the share link is for that one
  const recs = listFiles(call.id);
  const fileId = recs.length ? recs[Math.min(recs.length, Math.max(1, Number(url.searchParams.get('r')) || 1)) - 1].id : null;
  return {
    call,
    tz: getSettings().timezone,
    recordings: unlinkedRecordings(),
    preForm: f ? { id: f.id, url: f.url } : null,
    share: shareFor(call.id, url.origin, fileId),
    fileId,
    teams: callTeams(call.id, locals.dataUserId),
    notes: notesFor(call.id),
    guestReviews: guestReviewsFor(call.id),
    related: relatedCalls(call),
    // the person's lead (the call's own, or theirs by mobile, email or name)
    leadId: call.leadId ?? leadForPerson(call.offerId, { phone: call.phone, email: call.email, name: call.prospect })?.id ?? null,
    me: locals.dataUserId,
    // new notes or reviews from someone else, not acknowledged yet
    feedback: newFeedbackOn(locals.dataUserId, call.id),
    // your closer flow's parts, to review the call against (closing calls)
    flow: (getFlow()?.phases || []).map((p) => ({ key: p.key, goal: p.goal, steps: p.steps }))
  };
}
