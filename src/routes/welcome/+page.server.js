import { redirect } from '@sveltejs/kit';
import { identityOf } from '$lib/server/identity.js';
import { myTeams } from '$lib/server/teams.js';

// Setting up an account: your username and names, then your first offer, then (if you like) the tour.
export function load({ locals, url }) {
  if (!locals.user) redirect(303, '/login');
  const me = identityOf(locals.user.id);
  const hasOffer = !!locals.offer;
  // done with both (and not just come from them): nothing to do here
  if (me.done && hasOffer && !url.searchParams.has('done')) redirect(303, '/dashboard');
  return { me, hasOffer, email: locals.user.email, teams: myTeams(locals.user.id).map((t) => t.name) };
}
