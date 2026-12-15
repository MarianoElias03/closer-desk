import { db, ownOffers, ownRows, getCall, getOffer, currentUser } from './db.js';
import { isMember } from './teams.js';
import { canSeeTeamCall } from './callShare.js';
import { canSeeShared } from './sharedOffers.js';

/**
 * Every route with an id in its path names here how to check that id belongs to the signed-in user.
 * hooks.server.js runs this before the route, inside the user's context, so a guessed id from someone
 * else's account gets a 404. A new route with an id param that isn't listed is refused outright, so
 * nothing can leak by being forgotten.
 */
const has = (sql, ...args) => !!db.prepare(sql).get(...args);

const lead = (id) => has(`SELECT 1 FROM leads WHERE id = ? AND ${ownOffers()}`, Number(id));
const dmLead = (id) => has(`SELECT 1 FROM dm_leads WHERE id = ? AND ${ownOffers()}`, Number(id));
const call = (id) => !!getCall(id);
const form = (id) => has(`SELECT 1 FROM forms WHERE id = ? AND ${ownRows()}`, String(id));
const answer = (id) =>
  has(`SELECT 1 FROM form_answers a JOIN forms f ON f.id = a.form_id WHERE a.id = ? AND ${ownRows('f.user_id')}`, String(id));

export const CHECKS = {
  '/api/calls/[id]': (p) => call(p.id),
  '/api/calls/[id]/booking': (p) => call(p.id),
  '/api/calls/[id]/files': (p) => call(p.id),
  '/api/calls/[id]/files/[fileId]': (p) => call(p.id) && has('SELECT 1 FROM call_files WHERE id = ? AND call_id = ?', Number(p.fileId), p.id),
  '/api/calls/[id]/review': (p) => call(p.id),
  '/api/calls/[id]/type': (p) => call(p.id),
  '/api/calls/[id]/share': (p) => call(p.id),
  '/api/calls/[id]/notes': (p) => call(p.id),
  '/api/calls/[id]/guest-reviews': (p) => call(p.id),
  // profile photos: any signed-in account can see anyone's (they show beside names, e.g. in teams)
  '/api/avatars/[id]': (p) => /^\d+$/.test(p.id),
  '/api/calls/[id]/teams': (p) => call(p.id),
  '/api/calls/[id]/related': (p) => call(p.id),
  '/calls/[id]': (p) => call(p.id),
  '/api/dm/leads/[id]': (p) => dmLead(p.id),
  '/api/form-answers/[id]': (p) => answer(p.id),
  '/api/forms/[id]': (p) => form(p.id),
  '/api/leads/[id]': (p) => lead(p.id),
  '/api/leads/[id]/consent': (p) => lead(p.id),
  '/api/leads/[id]/dials': (p) => lead(p.id),
  '/api/leads/[id]/dials/[dialId]': (p) => lead(p.id) && has('SELECT 1 FROM lead_dials WHERE id = ? AND lead_id = ?', Number(p.dialId), Number(p.id)),
  '/api/leads/[id]/dials/[dialId]/files': (p) => lead(p.id) && has('SELECT 1 FROM lead_dials WHERE id = ? AND lead_id = ?', Number(p.dialId), Number(p.id)),
  '/api/leads/[id]/dials/[dialId]/type': (p) => lead(p.id) && has('SELECT 1 FROM lead_dials WHERE id = ? AND lead_id = ?', Number(p.dialId), Number(p.id)),
  '/api/leads/[id]/dials/[dialId]/review': (p) => lead(p.id) && has('SELECT 1 FROM lead_dials WHERE id = ? AND lead_id = ?', Number(p.dialId), Number(p.id)),
  // a call in a lead's history, on its own page
  '/leads/[id]/calls/[dialId]': (p) => lead(p.id) && has('SELECT 1 FROM lead_dials WHERE id = ? AND lead_id = ?', Number(p.dialId), Number(p.id)),
  '/api/leads/[id]/dials/[dialId]/files/[fileId]': (p) =>
    lead(p.id) && has('SELECT 1 FROM lead_dials WHERE id = ? AND lead_id = ?', Number(p.dialId), Number(p.id)) && has('SELECT 1 FROM call_files WHERE id = ? AND call_id = ?', Number(p.fileId), `dial:${Number(p.dialId)}`),
  '/api/leads/[id]/email': (p) => lead(p.id),
  '/api/leads/[id]/history': (p) => lead(p.id),
  '/api/leads/[id]/notes': (p) => lead(p.id),
  '/api/leads/[id]/close': (p) => lead(p.id),
  '/api/leads/[id]/precall.pdf': (p) => lead(p.id),
  '/api/leads/[id]/precall/send': (p) => lead(p.id),
  '/api/leads/[id]/precall': (p) => lead(p.id),
  '/api/leads/[id]/score': (p) => lead(p.id),
  '/api/offers/[id]': (p) => !!getOffer(p.id),
  '/api/offers/[id]/open': (p) => !!getOffer(p.id),
  // sharing your offer: yours only; its combined numbers: you and the people you let see them
  '/api/offers/[id]/share': (p) => !!getOffer(p.id),
  '/offers/[id]/shared': (p) => canSeeShared(p.id, currentUser()),
  '/leads/[id]': (p) => lead(p.id),
  // teams: members only (whose numbers are shared is decided inside)
  '/teams/[id]': (p) => isMember(p.id, currentUser()),
  '/api/teams/[id]': (p) => isMember(p.id, currentUser()),
  // the timeline: members only (which post or comment is checked inside, against this team)
  '/api/teams/[id]/feed': (p) => isMember(p.id, currentUser()),
  '/api/teams/[id]/meetings': (p) => isMember(p.id, currentUser()),
  // the team report: its owner and admins only
  '/teams/[id]/report': (p) => ['owner', 'admin'].includes(db.prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?').get(Number(p.id), Number(currentUser()))?.role),
  // a call up for review in the team: members only, and only while it's up
  '/teams/[id]/calls/[callId]': (p) => canSeeTeamCall(p.id, p.callId, currentUser()),
  '/api/teams/[id]/calls/[callId]': (p) => canSeeTeamCall(p.id, p.callId, currentUser()),
  '/api/teams/[id]/calls/[callId]/files/[fileId]': (p) =>
    canSeeTeamCall(p.id, p.callId, currentUser()) && has('SELECT 1 FROM call_files WHERE id = ? AND call_id = ?', Number(p.fileId), p.callId),
  // profiles: anyone signed in; what each viewer may see is decided in userProfile.js
  '/u/[username]': () => true,
  // admin pages check the admin flag themselves
  '/admin/users/[id]': () => true,
  '/api/admin/users/[id]': () => true,
  // random 24-hex ids, open so email previews can load them
  '/api/mail-images/[id]': () => true
};

/** true when the route has no id params, or its ids belong to the current user. */
export function allowed(routeId, params) {
  if (!routeId || !Object.keys(params || {}).length) return true;
  const check = CHECKS[routeId];
  if (!check) return false;
  try {
    return !!check(params);
  } catch {
    return false;
  }
}
