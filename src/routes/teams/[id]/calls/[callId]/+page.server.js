import { error } from '@sveltejs/kit';
import { teamCall } from '$lib/server/callShare.js';
import { db } from '$lib/server/db.js';

// a call up for review in the team (the guard has checked you're a member and it's up)
export function load({ params, locals }) {
  const got = teamCall(params.id, params.callId);
  if (!got) error(404, 'Not found');
  const team = db.prepare('SELECT id, name FROM teams WHERE id = ?').get(Number(params.id));
  const role = db.prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?').get(Number(params.id), locals.dataUserId)?.role;
  return { ...got, team, me: locals.dataUserId, manager: ['owner', 'admin'].includes(role) };
}
