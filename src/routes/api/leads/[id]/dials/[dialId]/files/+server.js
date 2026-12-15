import { json, error } from '@sveltejs/kit';
import { listFiles, saveFile, getFile, removeFile } from '$lib/server/callFiles.js';
import { transcribeOn, queueTranscript } from '$lib/server/transcribe.js';

// recordings on a call in a lead's history (the guard has checked the lead and the entry are yours)
const key = (p) => `dial:${Number(p.dialId)}`;

export function GET({ params }) {
  return json({ files: listFiles(key(params)), transcripts: transcribeOn() });
}

// attach one: the file is the request body, its name in x-file-name (URI-encoded)
export async function POST({ params, request }) {
  let name = 'recording';
  try {
    name = decodeURIComponent(request.headers.get('x-file-name') || 'recording');
  } catch {}
  try {
    const file = await saveFile(key(params), name, request.headers.get('content-type'), request.body, Number(request.headers.get('content-length')) || 0);
    if (file.kind === 'file') {
      removeFile(key(params), file.id);
      error(400, "That isn't audio or video. Attach the call recording itself.");
    }
    let note = null;
    if (transcribeOn()) {
      try {
        queueTranscript(key(params), file.id);
      } catch (e) {
        note = e.message; // saved, but over this month's transcription hours
      }
    }
    const { path: _p, ...out } = getFile(key(params), file.id);
    return json({ file: out, note });
  } catch (e) {
    if (e?.status) throw e;
    error(400, e.message);
  }
}
