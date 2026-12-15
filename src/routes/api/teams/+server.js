import { json, error } from '@sveltejs/kit';
import { createTeam, joinTeam, myTeams, createOrganisation } from '$lib/server/teams.js';

export const GET = ({ locals }) => json({ teams: myTeams(locals.dataUserId) });

// { action: 'create', name } or { action: 'join', token }
export async function POST({ request, locals }) {
  const b = await request.json().catch(() => ({}));
  try {
    if (b.action === 'create') return json({ id: createTeam(locals.dataUserId, b.name) });
    // an organisation: a team with one of your offers that everyone who joins gets a copy of
    if (b.action === 'create-org') return json({ id: createOrganisation(locals.dataUserId, b.name, b.offerId) });
    if (b.action === 'join') return json({ id: joinTeam(locals.dataUserId, b.token).id });
  } catch (e) {
    error(400, e.message);
  }
  error(400, 'Unknown action');
}
