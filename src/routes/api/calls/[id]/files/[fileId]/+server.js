import fs from 'node:fs';
import { Readable } from 'node:stream';
import { json, error } from '@sveltejs/kit';
import { getFile, removeFile } from '$lib/server/callFiles.js';
import { queueTranscript } from '$lib/server/transcribe.js';

// play or download one attached recording (supports seeking: Range requests)
export function GET({ params, request, url }) {
  const f = getFile(params.id, params.fileId);
  if (!f || !fs.existsSync(f.path)) error(404, 'File not found');
  const size = fs.statSync(f.path).size;
  const headers = {
    'content-type': f.mime,
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=3600',
    'content-disposition': `${url.searchParams.has('download') ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.name)}`
  };
  const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    return new Response(Readable.toWeb(fs.createReadStream(f.path, { start, end })), {
      status: 206,
      headers: { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(end - start + 1) }
    });
  }
  return new Response(Readable.toWeb(fs.createReadStream(f.path)), { headers: { ...headers, 'content-length': String(size) } });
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
