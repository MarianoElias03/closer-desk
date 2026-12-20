import { error } from '@sveltejs/kit';
import { coldLeads, linkableCalls, getSettings, reasonsUsed, leadTimeline } from '$lib/server/db.js';
import { dayKey, dayStartIso, addDays } from '$lib/time.js';
import { withDialFiles } from '$lib/server/callFiles.js';
import { transcribeOn } from '$lib/server/transcribe.js';
import { scoring } from '$lib/server/scoring.js';
import { listView, neighbours, listLeads, leadMode } from '$lib/leads.js';
import { igAccount, threadForHandle } from '$lib/server/instagram.js';

export function load({ params, locals, url }) {
  const tz = getSettings().timezone;
  const today = dayKey(Date.now(), tz);
  const leads = coldLeads(locals.offer.id);
  const id = Number(params.id);
  const lead = leads.find((l) => l.id === id);
  if (!lead) error(404, `That lead isn't on ${locals.offer.name}. Switch offer, or go back to the lead list.`);
  const view = listView(url.searchParams, leadMode(locals.offer));
  return {
    lead: { ...withDialFiles(lead), activity: leadTimeline(lead) },
    transcripts: transcribeOn(),
    view,
    nav: neighbours(leads, id, view, today),
    order: listLeads(leads, view, today).map((l) => l.id),
    reasons: reasonsUsed(locals.offer.id),
    scoring: scoring(locals.offer.id),
    // their Instagram conversation, when their contact is an @handle you've talked to
    ig: igAccount() ? threadForHandle(lead.contact, locals.offer.id) : null,
    linkable: linkableCalls(locals.offer.id, dayStartIso(addDays(today, -14), tz))
  };
}
