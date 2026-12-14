import { json, error } from '@sveltejs/kit';
import { createTeam, joinTeam, myTeams } from '$lib/server/teams.js';

export const GET = ({ locals }) => json({ teams: myTeams(locals.dataUserId) });

// { action: 'create', name } or { action: 'join', token }
export async function POST({ request, locals }) {
  const b = await request.json().catch(() => ({}));
  try {
    if (b.action === 'create') return json({ id: createTeam(locals.dataUserId, b.name) });
    if (b.action === 'join') return json({ id: joinTeam(locals.dataUserId, b.token).id });
  } catch (e) {
    error(400, e.message);
  }
  error(400, 'Unknown action');
}
