// The phases of a closing call that a call review scores (each out of 10), in call order, plus
// how well the call used your conversation toolbox. The steps of each phase and the toolbox
// itself are yours and live in the database (Closer flow page), not in the code.
export const PHASES = [
  { key: 'open', label: 'Open' },
  { key: 'pain', label: 'Pain gathering' },
  { key: 'info', label: 'Info gathering' },
  { key: 'future', label: 'Future pacing' },
  { key: 'present', label: 'Presentation' },
  { key: 'close', label: 'Close' },
  { key: 'objections', label: 'Objection handling' }
];
export const TOOLBOX = { key: 'toolbox', label: 'Toolbox' };
export const ALL = [...PHASES, TOOLBOX];

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The call's overall score: the average of the phases it was scored on (the toolbox doesn't count). */
export function overall(scores = {}) {
  const v = PHASES.map((p) => num(scores[p.key])).filter((x) => x != null);
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
}

/** Average of each phase (and the toolbox) over a list of reviews. */
export function averages(reviews) {
  const out = {};
  for (const p of ALL) {
    const v = reviews.map((r) => num(r?.scores?.[p.key])).filter((x) => x != null);
    out[p.key] = v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
  }
  return out;
}

/** red under 4, yellow under 7, green from 7 */
export const tone = (s) => (s == null ? '' : s < 4 ? 'red' : s < 7 ? 'yellow' : 'green');
