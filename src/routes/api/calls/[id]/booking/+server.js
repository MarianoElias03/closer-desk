import { json, error } from '@sveltejs/kit';
import { getCall } from '$lib/server/db.js';
import { bookingInfo, editBooking, moveBooking } from '$lib/server/booking.js';

// a call is changed from its own offer only (Simchat's calls from Simchat, Impact Vibe's from Impact Vibe)
function own(id, offer) {
  const call = getCall(id);
  if (!call) error(404, 'Call not found');
  if (call.offerId !== offer.id) error(403, `This call belongs to another offer. Switch to that offer to change it.`);
}

// a booking's link and guests (live from Google), and changes to it: move, meeting link, guests, invites
export async function GET({ params, locals }) {
  own(params.id, locals.offer);
  try {
    return json(await bookingInfo(params.id));
  } catch (e) {
    error(400, e.message);
  }
}
export async function POST({ params, request, locals }) {
  own(params.id, locals.offer);
  const b = await request.json().catch(() => ({}));
  try {
    if (b.moveTo !== undefined) return json(await moveBooking(params.id, b.moveTo, { copy: b.copy }));
    return json(await editBooking(params.id, b));
  } catch (e) {
    error(400, e.message);
  }
}
