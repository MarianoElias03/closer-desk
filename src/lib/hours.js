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

// ---- Day plan: blocks of your working week (admin, focused dialling...), kept only in Closer Desk ----
// Stored per account in the setting calendar.blocks as [{ id, days: [1..5], start, end, label, kind }],
// days being 0 (Sunday) to 6. Never written to Google Calendar and never counted as busy, so leads can
// still book these times.
export const BLOCK_KINDS = [
  { key: 'dialling', label: 'Dialling', tone: 'blue' },
  { key: 'calls', label: 'Sales calls', tone: 'green' },
  { key: 'admin', label: 'Admin', tone: 'yellow' },
  { key: 'focus', label: 'Focus', tone: 'slate' },
  { key: 'break', label: 'Break', tone: 'iron' },
  { key: 'other', label: 'Other', tone: 'iron' }
];
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const KIND_KEYS = BLOCK_KINDS.map((k) => k.key);
export const kindOf = (k) => BLOCK_KINDS.find((x) => x.key === k) || BLOCK_KINDS.at(-1);

/** The blocks from the stored setting (anything unreadable is dropped). */
export function parseBlocks(v) {
  try {
    const list = typeof v === 'string' ? JSON.parse(v) : v;
    if (!Array.isArray(list)) return [];
    return list
      .filter((b) => b && ok(b.start) && ok(b.end) && toMin(b.end) > toMin(b.start) && Array.isArray(b.days))
      .map((b) => ({ id: String(b.id || ''), days: b.days.map(Number).filter((d) => d >= 0 && d <= 6), start: b.start, end: b.end, label: String(b.label || ''), kind: KIND_KEYS.includes(b.kind) ? b.kind : 'other' }))
      .sort((a, b) => toMin(a.start) - toMin(b.start));
  } catch {
    return [];
  }
}

/** Clean blocks someone set up, or throw: 15 minutes or more, inside business hours, none overlapping. */
export function cleanBlocks(list, hours) {
  if (!Array.isArray(list)) throw new Error('Nothing to save');
  if (list.length > 60) throw new Error('That’s a lot of blocks. Keep it to 60 or fewer.');
  const out = list.map((b, i) => {
    if (!ok(b?.start) || !ok(b?.end)) throw new Error('Every block needs a start and an end time');
    const label = String(b.label || '').replace(/\s+/g, ' ').trim().slice(0, 40) || kindOf(b.kind).label;
    if (toMin(b.end) - toMin(b.start) < 15) throw new Error(`Make "${label}" at least 15 minutes long`);
    const days = [...new Set((Array.isArray(b.days) ? b.days : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
    if (!days.length) throw new Error(`Pick the days for "${label}"`);
    if (hours && (toMin(b.start) < toMin(hours.start) || toMin(b.end) > toMin(hours.end)))
      throw new Error(`"${label}" is outside your business hours (${hm(hours.start)} to ${hm(hours.end)})`);
    return { id: /^[\w-]{1,24}$/.test(String(b.id || '')) ? String(b.id) : `b${Date.now().toString(36)}${i}`, days, start: b.start, end: b.end, label, kind: KIND_KEYS.includes(b.kind) ? b.kind : 'other' };
  });
  for (let d = 0; d < 7; d++) {
    const day = out.filter((b) => b.days.includes(d)).sort((a, b) => toMin(a.start) - toMin(b.start));
    for (let i = 1; i < day.length; i++)
      if (toMin(day[i].start) < toMin(day[i - 1].end)) throw new Error(`"${day[i - 1].label}" and "${day[i].label}" overlap on ${DAY_NAMES[d]}`);
  }
  return out;
}

/** Day of the week (0 = Sunday) of a YYYY-MM-DD. */
export const weekdayOf = (day) => new Date(`${day}T12:00:00Z`).getUTCDay();
/** That day's blocks, earliest first. */
export const blocksOn = (blocks, day) => blocks.filter((b) => b.days.includes(weekdayOf(day))).sort((a, b) => toMin(a.start) - toMin(b.start));
/** The block you're in now and the next one today. minNow: minutes since midnight. */
export function nowAndNext(blocks, day, minNow) {
  const list = blocksOn(blocks, day);
  return { now: list.find((b) => toMin(b.start) <= minNow && minNow < toMin(b.end)) || null, next: list.find((b) => toMin(b.start) > minNow) || null };
}
