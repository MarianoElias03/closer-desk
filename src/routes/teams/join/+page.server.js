import { teamForInvite, isMember } from '$lib/server/teams.js';
// /teams/join?t=...: the team link. Signed out, the sign-in page takes over (and can make an account).
export function load({ url, locals }) {
  const token = url.searchParams.get('t') || '';
  const team = teamForInvite(token);
  return { token, team, already: team ? isMember(team.id, locals.dataUserId) : false };
}
