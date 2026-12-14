import { error } from '@sveltejs/kit';
import { teamBoard, myTeamOffers, periodRange } from '$lib/server/teams.js';
import { teamCalls } from '$lib/server/callShare.js';
import { getSettings } from '$lib/server/db.js';
import { dayKey } from '$lib/time.js';

const PERIODS = ['week', 'month', 'last-month', 'all'];
export function load({ params, url, locals }) {
  const period = PERIODS.includes(url.searchParams.get('p')) ? url.searchParams.get('p') : 'month';
  const sort = ['cash', 'closed', 'closeRate', 'showRate', 'calls', 'dials', 'booked'].includes(url.searchParams.get('s')) ? url.searchParams.get('s') : 'cash';
  const [from, to] = periodRange(period, dayKey(Date.now(), getSettings().timezone));
  const board = teamBoard(params.id, from, to);
  if (!board) error(404, 'Not found');
  const me = board.members.find((m) => m.id === locals.dataUserId);
  return { ...board, me: locals.dataUserId, myRole: me?.role || 'member', myOffers: myTeamOffers(params.id), reviews: teamCalls(params.id), period, sort, from, to };
}
