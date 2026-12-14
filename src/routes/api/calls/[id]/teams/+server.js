import { json, error } from '@sveltejs/kit';
import { nominate, unnominate, callTeams } from '$lib/server/callShare.js';

// put your call up for review in a team you're in, or take it off
// POST { action: 'nominate', teamId, ask, showName } | { action: 'remove', teamId }
export async function POST({ params, request, locals }) {
  const b = await request.json().catch(() => ({}));
  const me = locals.dataUserId;
  if (!callTeams(params.id, me).some((t) => t.id === Number(b.teamId))) error(404, 'Team not found');
  try {
    if (b.action === 'nominate') nominate(params.id, me, b.teamId, { ask: b.ask, showName: !!b.showName });
    else if (b.action === 'remove') unnominate(params.id, b.teamId);
    else error(400, 'Unknown action');
  } catch (e) {
    if (e?.status) throw e;
    error(400, e.message);
  }
  return json({ teams: callTeams(params.id, me) });
}
