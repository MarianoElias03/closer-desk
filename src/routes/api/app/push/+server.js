import { json, error } from '@sveltejs/kit';
import { appConfig, saveDevice, removeDevice } from '$lib/server/fcm.js';

// The Android app's notifications (Firebase): GET what it needs to register (null when the server
// isn't set up for it), POST { token, device } when it has a token, DELETE { token } when signing out.
// Always your own account (never "view as").
export const GET = () => json({ firebase: appConfig() });
export async function POST({ request, locals }) {
  const b = await request.json().catch(() => ({}));
  try {
    saveDevice(locals.user.id, b.token, b.device);
    return json({ ok: true });
  } catch (e) {
    error(400, e.message);
  }
}
export async function DELETE({ request, locals }) {
  const b = await request.json().catch(() => ({}));
  return json({ removed: removeDevice(locals.user.id, b.token) });
}
