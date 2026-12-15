import { report } from '$lib/server/report.js';
import { getSettings, db } from '$lib/server/db.js';

// a team's numbers, for its owner and admins (the guard checks that)
export function load({ params, url }) {
  const team = db.prepare('SELECT id, name FROM teams WHERE id = ?').get(Number(params.id));
  return { team, r: report({ kind: 'team', teamId: team.id }, url.searchParams.get('p') || 'month', getSettings().timezone) };
}
