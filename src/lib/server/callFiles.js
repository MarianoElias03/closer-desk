import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { db } from './db.js';
import { ownerOfCall, checkStorage } from './limits.js';

/**
 * Recordings you downloaded (Zoom, phone, Fathom, a voice memo) attached to a call, so the call has
 * them in Closer Desk. Any file works; audio and video play right in the call. Files are kept in
 * DATA_DIR/call-files under a random name, and the call_files table has what each one is.
 */

const DIR = path.join(process.env.DATA_DIR || path.resolve('data'), 'call-files');
export const MAX_BYTES = 2 * 1024 ** 3;
const KEEP_FREE = 500 * 1024 ** 2; // never fill the disk: leave this much free after a file

const MIME = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', webm: 'video/webm', flac: 'audio/flac', amr: 'audio/amr',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', mkv: 'video/x-matroska', txt: 'text/plain', vtt: 'text/vtt', pdf: 'application/pdf',
  // documents attached to email templates
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', zip: 'application/zip'
};
/** What a file really is, from its first bytes (recordings often come with no extension). */
export function sniff(file) {
  let b;
  try {
    const fd = fs.openSync(file, 'r');
    b = Buffer.alloc(16);
    fs.readSync(fd, b, 0, 16, 0);
    fs.closeSync(fd);
  } catch {
    return null;
  }
  const at = (i, t) => b.toString('latin1', i, i + t.length) === t;
  if (at(0, 'RIFF') && at(8, 'WAVE')) return ['audio/wav', 'wav'];
  if (at(0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0)) return ['audio/mpeg', 'mp3'];
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return ['audio/aac', 'aac'];
  if (at(0, 'OggS')) return ['audio/ogg', 'ogg'];
  if (at(0, 'fLaC')) return ['audio/flac', 'flac'];
  if (at(0, '#!AMR')) return ['audio/amr', 'amr'];
  if (at(4, 'ftyp')) {
    const brand = b.toString('latin1', 8, 12);
    if (/^M4A|^M4B/.test(brand)) return ['audio/mp4', 'm4a'];
    if (brand === 'qt  ') return ['video/quicktime', 'mov'];
    return ['video/mp4', 'mp4'];
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return ['video/webm', 'webm'];
  if (at(0, '%PDF')) return ['application/pdf', 'pdf'];
  return null;
}

const extOf = (name) => (String(name).match(/\.([a-z0-9]{1,5})$/i)?.[1] || '').toLowerCase();
const cleanName = (name) =>
  String(name || 'recording')
    .replace(/[\\/\u0000-\u001f"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180) || 'recording';
const shape = (r) => ({
  id: r.id,
  callId: r.call_id,
  name: r.name,
  mime: r.mime,
  size: r.size,
  createdAt: r.created_at,
  kind: r.mime.startsWith('audio/') ? 'audio' : r.mime.startsWith('video/') ? 'video' : 'file',
  transcript: {
    status: r.tr_status || '',
    text: r.tr_text || '',
    segments: (() => {
      try {
        return JSON.parse(r.tr_segments || '[]');
      } catch {
        return [];
      }
    })(),
    error: r.tr_error || '',
    progress: r.tr_progress || 0,
    at: r.tr_at || null
  },
  url: fileUrl(r)
});
// a call's recordings, or (call_id "dial:<id>") one on a call in a lead's history
function fileUrl(r) {
  const dial = String(r.call_id).match(/^dial:(\d+)$/);
  if (!dial) return `/api/calls/${encodeURIComponent(r.call_id)}/files/${r.id}`;
  const lead = db.prepare('SELECT lead_id FROM lead_dials WHERE id = ?').get(Number(dial[1]))?.lead_id;
  return `/api/leads/${lead}/dials/${dial[1]}/files/${r.id}`;
}
/** The lead with each history entry's recordings on it (d.files). */
export function withDialFiles(lead) {
  if (!lead) return lead;
  return { ...lead, dials: lead.dials.map((d) => ({ ...d, files: listFiles(`dial:${d.id}`).filter((f) => f.kind !== 'file') })) };
}

export const listFiles = (callId) => db.prepare('SELECT * FROM call_files WHERE call_id = ? ORDER BY id').all(callId).map(shape);
export function getFile(callId, id) {
  const r = db.prepare('SELECT * FROM call_files WHERE id = ? AND call_id = ?').get(Number(id), callId);
  return r ? { ...shape(r), path: path.join(DIR, r.file) } : null;
}

/** Save an uploaded file (a web ReadableStream) on a call. size: the size the browser said it is. */
export async function saveFile(callId, name, type, body, size) {
  if (!body) throw new Error('Pick a file');
  if (size > MAX_BYTES) throw new Error('That file is over 2 GB. Export it smaller (audio only is plenty) and try again.');
  const owner = ownerOfCall(callId);
  checkStorage(owner, size);
  fs.mkdirSync(DIR, { recursive: true });
  const st = fs.statfsSync(DIR);
  if (st.bavail * st.bsize < (size || 0) + KEEP_FREE) throw new Error("There isn't enough space on the server for that file");
  name = cleanName(name);
  const ext = extOf(name);
  let mime = MIME[ext] || (/^[\w.+-]+\/[\w.+-]+$/.test(type || '') ? type : 'application/octet-stream');
  const file = `${crypto.randomBytes(12).toString('hex')}${ext ? `.${ext}` : ''}`;
  const dest = path.join(DIR, file);
  let n = 0;
  const count = new Transform({
    transform(chunk, _e, cb) {
      n += chunk.length;
      cb(n > MAX_BYTES ? new Error('That file is over 2 GB') : null, chunk);
    }
  });
  try {
    await pipeline(Readable.fromWeb(body), count, fs.createWriteStream(dest, { flags: 'wx' }));
  } catch (e) {
    fs.rmSync(dest, { force: true });
    throw new Error(/over 2 GB/.test(e.message) ? e.message : 'The upload stopped part way. Try again.');
  }
  if (!n) {
    fs.rmSync(dest, { force: true });
    throw new Error('That file is empty');
  }
  try {
    checkStorage(owner, n); // the browser may have said a smaller size than it sent
  } catch (e) {
    fs.rmSync(dest, { force: true });
    throw e;
  }
  // no extension (or an unknown one): look at the file itself
  if (!MIME[ext]) {
    const got = sniff(dest);
    if (got) {
      mime = got[0];
      if (!ext) name = `${name}.${got[1]}`;
    }
  }
  const id = db
    .prepare('INSERT INTO call_files(call_id, name, mime, size, file, created_at) VALUES(?, ?, ?, ?, ?, ?)')
    .run(callId, name, mime, n, file, new Date().toISOString()).lastInsertRowid;
  const { path: _p, ...saved } = getFile(callId, id);
  return saved;
}

/**
 * Files saved before the type was read from the file itself: work out what they are, give them an
 * extension, and queue audio and video for a transcript. Returns how many were fixed.
 */
export function fixUnknownFiles() {
  let n = 0;
  for (const r of db.prepare("SELECT id, name, file, tr_status FROM call_files WHERE mime = 'application/octet-stream' AND call_id NOT LIKE 'tpl:%'").all()) {
    const got = sniff(path.join(DIR, r.file));
    if (!got) continue;
    const name = extOf(r.name) ? r.name : `${r.name}.${got[1]}`;
    const media = /^(audio|video)\//.test(got[0]);
    db.prepare('UPDATE call_files SET mime = ?, name = ?, tr_status = ? WHERE id = ?').run(got[0], name, media && !r.tr_status ? 'queued' : r.tr_status, r.id);
    n++;
  }
  return n;
}

export function removeFile(callId, id) {
  const f = getFile(callId, id);
  if (!f) return false;
  db.prepare('DELETE FROM call_files WHERE id = ?').run(f.id);
  db.prepare('DELETE FROM call_notes WHERE call_id = ? AND file_id = ?').run(callId, f.id); // table made in callShare.js
  fs.rmSync(f.path, { force: true });
  return true;
}
/** A call that's deleted takes its files with it. */
export function removeFilesFor(callId) {
  for (const f of listFiles(callId)) removeFile(callId, f.id);
}

/** Stream a file to the browser, with seeking (Range requests). f: from getFile(). */
export function serveFile(f, request, url, extra = {}) {
  if (!f || !fs.existsSync(f.path)) return new Response('File not found', { status: 404 });
  const size = fs.statSync(f.path).size;
  const headers = {
    'content-type': f.mime,
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=3600',
    'content-disposition': `${url.searchParams.has('download') ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    ...extra
  };
  const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    return new Response(Readable.toWeb(fs.createReadStream(f.path, { start, end })), {
      status: 206,
      headers: { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(end - start + 1) }
    });
  }
  return new Response(Readable.toWeb(fs.createReadStream(f.path)), { headers: { ...headers, 'content-length': String(size) } });
}
