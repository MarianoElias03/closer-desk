import { json, error } from '@sveltejs/kit';
import { getFile, removeFile, serveFile } from '$lib/server/callFiles.js';
import { queueTranscript } from '$lib/server/transcribe.js';

// play or download one attached recording (supports seeking: Range requests)
export function GET({ params, request, url }) {
  const f = getFile(params.id, params.fileId);
  if (!f) error(404, 'File not found');
  return serveFile(f, request, url);
}

export function DELETE({ params }) {
  if (!removeFile(params.id, params.fileId)) error(404, 'File not found');
  return json({ ok: true });
}

// { action: 'transcribe' }: make (or redo) its transcript
export async function POST({ params, request }) {
  const b = await request.json().catch(() => ({}));
  if (b.action !== 'transcribe') error(400, 'Unknown action');
  try {
    queueTranscript(params.id, params.fileId);
  } catch (e) {
    error(400, e.message);
  }
  return json({ ok: true });
}
