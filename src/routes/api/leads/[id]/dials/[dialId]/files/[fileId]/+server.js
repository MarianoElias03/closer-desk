import { json, error } from '@sveltejs/kit';
import { getFile, removeFile, serveFile } from '$lib/server/callFiles.js';
import { queueTranscript } from '$lib/server/transcribe.js';

// one recording on a call in a lead's history: play it (with seeking), remove it, or transcribe it
const key = (p) => `dial:${Number(p.dialId)}`;

export function GET({ params, request, url }) {
  const f = getFile(key(params), params.fileId);
  if (!f) error(404, 'File not found');
  return serveFile(f, request, url);
}

export function DELETE({ params }) {
  if (!removeFile(key(params), params.fileId)) error(404, 'File not found');
  return json({ ok: true });
}

// { action: 'transcribe' }: make (or redo) its transcript
export async function POST({ params, request }) {
  const b = await request.json().catch(() => ({}));
  if (b.action !== 'transcribe') error(400, 'Unknown action');
  try {
    queueTranscript(key(params), params.fileId);
  } catch (e) {
    error(400, e.message);
  }
  return json({ ok: true });
}
