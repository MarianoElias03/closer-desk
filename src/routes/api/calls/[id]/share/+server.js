import { json, error } from '@sveltejs/kit';
import { makeShare, stopShare, setShareName, shareFor } from '$lib/server/callShare.js';

// the call's read-only share link (the guard has checked the call is yours)
// POST { action: 'make', showName } | { action: 'name', showName } | { action: 'stop' }
export async function POST({ params, request, locals, url }) {
  const b = await request.json().catch(() => ({}));
  if (b.action === 'make') return json({ share: makeShare(params.id, locals.dataUserId, { showName: !!b.showName }, url.origin) });
  if (b.action === 'name') {
    setShareName(params.id, !!b.showName);
    return json({ share: shareFor(params.id, url.origin) });
  }
  if (b.action === 'stop') {
    stopShare(params.id);
    return json({ share: null });
  }
  error(400, 'Unknown action');
}
