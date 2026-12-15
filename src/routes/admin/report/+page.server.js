import { error } from '@sveltejs/kit';
import { report } from '$lib/server/report.js';
import { getSettings } from '$lib/server/db.js';

// the whole site's numbers, for its admins (deleted offers' anonymous totals included)
export function load({ locals, url }) {
  if (!locals.user?.isAdmin) error(404, 'Not found');
  return { r: report({ kind: 'platform' }, url.searchParams.get('p') || 'month', getSettings().timezone) };
}
