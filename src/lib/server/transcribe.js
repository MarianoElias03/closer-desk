import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { db } from './db.js';
import { getFile } from './callFiles.js';

/**
 * Transcripts of attached recordings, made by your own Whisper server (an OpenAI-compatible
 * /v1/audio/transcriptions endpoint, set as WHISPER_URL, model WHISPER_MODEL). Nothing goes to an
 * outside service. One recording at a time; a new upload is queued straight away, and anything left
 * half done by a restart is picked up again.
 */

const env = process.env;
export const transcribeOn = () => Boolean(env.WHISPER_URL);
const MODEL = () => env.WHISPER_MODEL || 'Systran/faster-whisper-large-v3';

/** POST the file as multipart, streamed (recordings can be big), with a long timeout. */
function whisper(file, name) {
  return new Promise((resolve, reject) => {
    const u = new URL('/v1/audio/transcriptions', env.WHISPER_URL);
    const b = `----closerdesk${crypto.randomBytes(8).toString('hex')}`;
    const field = (k, v) => `--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`;
    const head = Buffer.from(
      field('model', MODEL()) +
        field('response_format', 'verbose_json') +
        field('language', env.WHISPER_LANGUAGE || 'en') +
        `--${b}\r\nContent-Disposition: form-data; name="file"; filename="${encodeURIComponent(name)}"\r\nContent-Type: application/octet-stream\r\n\r\n`
    );
    const tail = Buffer.from(`\r\n--${b}--\r\n`);
    const size = fs.statSync(file).size;
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      method: 'POST',
      headers: { 'content-type': `multipart/form-data; boundary=${b}`, 'content-length': head.length + size + tail.length },
      timeout: 2 * 60 * 60 * 1000
    });
    req.on('timeout', () => req.destroy(new Error('The transcript took too long')));
    req.on('error', (e) => reject(new Error(/ECONNREFUSED|EHOSTUNREACH|ENOTFOUND|ETIMEDOUT/.test(e.code || e.message) ? "The transcription server isn't answering" : e.message)));
    req.on('response', (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (body += d));
      res.on('end', () => {
        let j = null;
        try {
          j = JSON.parse(body);
        } catch {}
        if (res.statusCode >= 300 || !j) return reject(new Error(j?.detail || j?.error?.message || `The transcription server said ${res.statusCode}`));
        resolve(j);
      });
    });
    req.write(head);
    const rs = fs.createReadStream(file);
    rs.on('error', (e) => req.destroy(e));
    rs.on('end', () => req.end(tail));
    rs.pipe(req, { end: false });
  });
}

let busy = false;
async function work() {
  if (busy || !transcribeOn()) return;
  busy = true;
  try {
    for (;;) {
      const r = db.prepare("SELECT id, call_id FROM call_files WHERE tr_status = 'queued' ORDER BY id LIMIT 1").get();
      if (!r) break;
      db.prepare("UPDATE call_files SET tr_status = 'working', tr_error = NULL WHERE id = ?").run(r.id);
      const f = getFile(r.call_id, r.id);
      try {
        if (!f || !fs.existsSync(f.path)) throw new Error('The recording is gone');
        const j = await whisper(f.path, f.name);
        const segments = (j.segments || []).map((s) => ({ start: Math.round(s.start * 10) / 10, end: Math.round(s.end * 10) / 10, text: String(s.text || '').trim() })).filter((s) => s.text);
        const text = segments.length ? segments.map((s) => s.text).join(' ') : String(j.text || '').trim();
        // removed while it was being transcribed: nothing to save
        db.prepare("UPDATE call_files SET tr_status = 'done', tr_text = ?, tr_segments = ?, tr_error = NULL, tr_at = ? WHERE id = ?").run(
          text || '(No speech found)',
          JSON.stringify(segments),
          new Date().toISOString(),
          r.id
        );
      } catch (e) {
        console.error('[transcribe]', e.message);
        db.prepare("UPDATE call_files SET tr_status = 'error', tr_error = ? WHERE id = ?").run(String(e.message).slice(0, 300), r.id);
      }
    }
  } finally {
    busy = false;
  }
}

/** Queue a recording for its transcript (audio and video only). */
export function queueTranscript(callId, id) {
  if (!transcribeOn()) throw new Error("Transcripts aren't set up on this server");
  const f = getFile(callId, id);
  if (!f) throw new Error('File not found');
  if (f.kind === 'file') throw new Error('Only audio and video can be transcribed');
  db.prepare("UPDATE call_files SET tr_status = 'queued', tr_error = NULL WHERE id = ? AND tr_status != 'working'").run(f.id);
  work();
}

/** On start: anything a restart cut off goes back in the queue. */
export function startTranscripts() {
  if (!transcribeOn()) return;
  db.prepare("UPDATE call_files SET tr_status = 'queued' WHERE tr_status = 'working'").run();
  setTimeout(work, 5000);
}
