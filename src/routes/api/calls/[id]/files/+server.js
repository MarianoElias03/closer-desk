import { json, error } from '@sveltejs/kit';
import { getCall } from '$lib/server/db.js';
import { listFiles, saveFile, getFile } from '$lib/server/callFiles.js';
import { transcribeOn, queueTranscript } from '$lib/server/transcribe.js';

// the recordings attached to a call
export function GET({ params }) {
  if (!getCall(params.id)) error(404, 'Call not found');
  return json({ files: listFiles(params.id), transcripts: transcribeOn() });
}

// attach one: the file is the request body, its name in x-file-name (URI-encoded)
export async function POST({ params, request }) {
  if (!getCall(params.id)) error(404, 'Call not found');
  let name = 'recording';
  try {
    name = decodeURIComponent(request.headers.get('x-file-name') || 'recording');
  } catch {}
  try {
    const file = await saveFile(params.id, name, request.headers.get('content-type'), request.body, Number(request.headers.get('content-length')) || 0);
    // audio and video get their transcript started straight away
    let note = null;
    if (transcribeOn() && file.kind !== 'file') {
      try {
        queueTranscript(params.id, file.id);
      } catch (e) {
        note = e.message; // saved, but over this month's transcription hours
      }
    }
    const { path: _p, ...out } = getFile(params.id, file.id);
    return json({ file: out, note });
  } catch (e) {
    error(400, e.message);
  }
}
