import { error } from '@sveltejs/kit';
import { sharedFile } from '$lib/server/callShare.js';
import { serveFile } from '$lib/server/callFiles.js';

// a recording on a shared call: anyone with the link (no account). Only that call's recordings.
export function GET({ params, request, url }) {
  const f = sharedFile(params.token, params.fileId);
  if (!f) error(404, 'Not found');
  return serveFile(f, request, url, { 'x-robots-tag': 'noindex', 'cache-control': 'private, no-store' });
}
