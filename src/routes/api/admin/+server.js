import { json, error } from '@sveltejs/kit';
import { syncAll } from '$lib/server/sync.js';
import {
  createInvite,
  revokeInvite,
  setDisabled,
  signOutEverywhere,
  resetPassword,
  setAdmin,
  viewAs,
  userExists,
  syncUser,
  overview,
  setSignupMode
} from '$lib/server/admin.js';

const admin = (locals) => {
  if (!locals.user?.isAdmin) error(403, 'Admins only');
  return locals.user;
};

export function GET({ locals }) {
  admin(locals);
  return json(overview());
}

// One admin action per request: { action, userId?, ... }. Every change is in the admin log.
export async function POST({ request, locals, url }) {
  const me = admin(locals);
  const b = await request.json().catch(() => ({}));
  const id = b.userId == null ? null : Number(b.userId);
  const needUser = () => {
    if (id == null || !userExists(id)) error(404, 'No such account');
    return id;
  };
  try {
    switch (b.action) {
      case 'invite': {
        const token = createInvite(me.id, b.note || '');
        const base = (process.env.APP_URL || process.env.ORIGIN || url.origin).replace(/\/$/, '');
        return json({ link: `${base}/join?t=${token}` });
      }
      case 'revoke-invite':
        return json({ removed: revokeInvite(b.inviteId) });
      case 'disable':
        setDisabled(me.id, needUser(), true);
        return json({ ok: true });
      case 'enable':
        setDisabled(me.id, needUser(), false);
        return json({ ok: true });
      case 'sign-out':
        return json({ devices: signOutEverywhere(me.id, needUser()) });
      case 'reset-password':
        return json({ password: resetPassword(me.id, needUser()) });
      case 'make-admin':
        setAdmin(me.id, needUser(), true);
        return json({ ok: true });
      case 'remove-admin':
        setAdmin(me.id, needUser(), false);
        return json({ ok: true });
      case 'view-as':
        viewAs(me.id, me.sessionId, needUser());
        return json({ ok: true });
      case 'stop-view-as':
        viewAs(me.id, me.sessionId, null);
        return json({ ok: true });
      case 'signup-mode':
        setSignupMode(me.id, String(b.mode));
        return json({ ok: true });
      case 'sync':
        return json(await syncUser(me.id, needUser(), syncAll));
      default:
        error(400, 'Unknown action');
    }
  } catch (e) {
    if (e?.status) throw e;
    error(400, e.message);
  }
}
