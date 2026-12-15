// Business hours: when you work, for the Calendar's "Business hours" view. Kept per account in the
// setting calendar.hours as { start: 'HH:MM', end: 'HH:MM' }; 8am to 8pm until you set them.
export const DEFAULT_HOURS = { start: '08:00', end: '20:00' };
const ok = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t || ''));
export const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** The hours from the stored setting, falling back to the default. */
export function parseHours(v) {
  try {
    const h = typeof v === 'string' ? JSON.parse(v) : v;
    if (h && ok(h.start) && ok(h.end) && toMin(h.end) > toMin(h.start)) return { start: h.start, end: h.end };
  } catch {}
  return { ...DEFAULT_HOURS };
}
/** Clean hours someone typed in, or throw. */
export function cleanHours(h) {
  if (!ok(h?.start) || !ok(h?.end)) throw new Error('Pick a start and an end time');
  if (toMin(h.end) - toMin(h.start) < 60) throw new Error('Make the day at least an hour long');
  return { start: h.start, end: h.end };
}
/** "8am", "5:30pm" */
export function hm(t) {
  const m = toMin(t);
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
}
