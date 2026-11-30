import { callsRange, getSettings, listOffers } from '$lib/server/db.js';
import { dayKey, weekStart, addDays, dayStartIso } from '$lib/time.js';
// All offers > Calendar: every offer's bookings for a week
export function load({ url }) {
  const tz = getSettings().timezone;
  const today = dayKey(Date.now(), tz);
  const w = url.searchParams.get('w');
  const start = weekStart(/^\d{4}-\d{2}-\d{2}$/.test(w || '') ? w : today);
  return {
    all: true,
    week: start,
    calls: callsRange(null, dayStartIso(start, tz), dayStartIso(addDays(start, 7), tz)),
    allOffers: listOffers({ includeArchived: false }).map((o) => ({ id: o.id, name: o.name })),
    recordings: []
  };
}
