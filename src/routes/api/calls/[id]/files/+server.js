import { json, error } from '@sveltejs/kit';
import { getCall } from '$lib/server/db.js';
import { listFiles, saveFile } from '$lib/server/callFiles.js';

// the recordings attached to a call
export function GET({ params }) {
  if (!getCall(params.id)) error(404, 'Call not found');
  return json({ files: listFiles(params.id) });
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
    return json({ file });
  } catch (e) {
    error(400, e.message);
  }
}
