import { error } from '@sveltejs/kit';
import { teamFile } from '$lib/server/callShare.js';
import { serveFile } from '$lib/server/callFiles.js';

// a recording on a call up for review in the team (the guard has checked you're a member and it's up)
export function GET({ params, request, url }) {
  const f = teamFile(params.id, params.callId, params.fileId);
  if (!f) error(404, 'Not found');
  return serveFile(f, request, url);
}
