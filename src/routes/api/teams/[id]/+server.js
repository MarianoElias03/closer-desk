import { json, error } from '@sveltejs/kit';
import { renameTeam, deleteTeam, newTeamInvite, stopTeamInvite, leaveTeam, kickMember, setRole, setTeamOffers, setMaxMembers, setInviteMode, setMemberInvite } from '$lib/server/teams.js';
import { forgetTeamFeed } from '$lib/server/teamFeed.js';
import { forgetTeamMeetings } from '$lib/server/teamMeetings.js';

// Team changes (the guard has already checked you're a member). One action per request.
export async function POST({ request, locals, params, url }) {
  const me = locals.dataUserId;
  const id = Number(params.id);
  const b = await request.json().catch(() => ({}));
  try {
    switch (b.action) {
      case 'rename':
        renameTeam(me, id, b.name);
        return json({ ok: true });
      case 'invite': {
        const { token, days } = newTeamInvite(me, id);
        const base = (process.env.APP_URL || process.env.ORIGIN || url.origin).replace(/\/$/, '');
        return json({ link: `${base}/teams/join?t=${token}`, days });
      }
      case 'invite-mode':
        setInviteMode(me, id, b.mode);
        return json({ ok: true });
      case 'member-invite':
        setMemberInvite(me, id, b.userId, !!b.on);
        return json({ ok: true });
      case 'stop-invite':
        stopTeamInvite(me, id);
        return json({ ok: true });
      case 'offers':
        setTeamOffers(me, id, b.offerIds);
        return json({ ok: true });
      case 'leave':
        leaveTeam(me, id);
        return json({ ok: true });
      case 'remove':
        kickMember(me, id, b.userId);
        return json({ ok: true });
      case 'role':
        setRole(me, id, b.userId, b.role);
        return json({ ok: true });
      case 'delete':
        deleteTeam(me, id);
        forgetTeamFeed(id);
        forgetTeamMeetings(id);
        return json({ ok: true });
      case 'settings':
        setMaxMembers(me, id, b.maxMembers);
        return json({ ok: true });
      default:
        error(400, 'Unknown action');
    }
  } catch (e) {
    if (e?.status) throw e;
    error(400, e.message);
  }
}
