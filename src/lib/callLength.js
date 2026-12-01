// How long a call runs. Not every call is the same length, so you pick it when booking or adding one;
// the last length you picked (per call type) is remembered on this device as the next default.
export const LENGTHS = [15, 30, 45, 60, 75, 90, 120];
export const lengthLabel = (m) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60}` : `${m / 60} h`);

const key = (kind) => `closerDesk.callLength.${String(kind || 'call').toLowerCase()}`;
export function lastLength(kind, fallback = 60) {
  try {
    const n = Number(localStorage.getItem(key(kind)));
    return n >= 5 && n <= 480 ? n : fallback;
  } catch {
    return fallback;
  }
}
export function rememberLength(kind, m) {
  try {
    localStorage.setItem(key(kind), String(m));
  } catch {}
}
