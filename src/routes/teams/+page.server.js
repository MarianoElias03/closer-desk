import { myTeams } from '$lib/server/teams.js';
export const load = ({ locals }) => ({ teams: myTeams(locals.dataUserId) });
