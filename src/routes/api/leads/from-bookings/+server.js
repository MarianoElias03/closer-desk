import { json } from '@sveltejs/kit';
import { ensureBookingLeads } from '$lib/server/db.js';

// "Make leads from bookings": every booked call you've had (not just the last 60 days) gets its
// person's lead, matched to one you already have or made new. Returns how many were made.
export function POST() {
  return json({ made: ensureBookingLeads({ all: true }) });
}
