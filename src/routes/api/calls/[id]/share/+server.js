import { json, error } from '@sveltejs/kit';
import { makeShare, stopShare, setShareName, shareFor, fileOnCall } from '$lib/server/callShare.js';

// one recording's read-only share link (the guard has checked the call is yours)
// POST { action: 'make', fileId, showName } | { action: 'name', fileId, showName } | { action: 'stop', fileId }
// fileId is null only for a call with no recording yet
export async function POST({ params, request, locals, url }) {
  const b = await request.json().catch(() => ({}));
  const fileId = b.fileId == null ? null : Number(b.fileId);
  if (fileId != null && !fileOnCall(params.id, fileId)) error(400, 'That recording is not on this call');
  if (b.action === 'make') return json({ share: makeShare(params.id, locals.dataUserId, { showName: !!b.showName, fileId }, url.origin) });
  if (b.action === 'name') {
    setShareName(params.id, !!b.showName, fileId);
    return json({ share: shareFor(params.id, url.origin, fileId) });
  }
  if (b.action === 'stop') {
    stopShare(params.id, fileId);
    return json({ share: null });
  }
  error(400, 'Unknown action');
}
