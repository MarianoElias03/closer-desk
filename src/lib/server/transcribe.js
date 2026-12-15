import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { db } from './db.js';
import { getFile, fixUnknownFiles } from './callFiles.js';
import { ownerOfCall, checkTranscribe } from './limits.js';

/**
 * Transcripts of attached recordings, made by any OpenAI-compatible /v1/audio/transcriptions endpoint:
 * your own Whisper server, or a hosted one such as Groq or OpenAI. Set WHISPER_URL to its base
 * (e.g. http://whisper:8000, https://api.groq.com/openai/v1 or https://api.openai.com/v1), the model as
 * WHISPER_MODEL, and WHISPER_API_KEY when the service needs one. One recording at a time; a new upload is queued straight away, and anything left
 * half done by a restart is picked up again.
 *
 * Whisper given a whole long call tends to get stuck repeating one word ("Yeah. Yeah. Yeah.") for the
 * rest of it, so the recording is turned into 16 kHz mono WAV (with ffmpeg, unless it already is one)
 * and sent in pieces of about two minutes, each cut at a quiet moment.
 */

const env = process.env;
// AssemblyAI (ASSEMBLYAI_API_KEY) is used when its key is set: real word timings and who's speaking.
// Otherwise any OpenAI-style Whisper endpoint (WHISPER_URL).
const useAssembly = () => Boolean(env.ASSEMBLYAI_API_KEY);
export const transcribeOn = () => useAssembly() || Boolean(env.WHISPER_URL);
const MODEL = () => env.WHISPER_MODEL || 'Systran/faster-whisper-large-v3';
// The base may stop at the host (".../v1" is added) or already end in "/v1" (as hosted services give it).
function endpoint() {
  const u = new URL(env.WHISPER_URL);
  const base = u.pathname.replace(/\/+$/, '');
  u.pathname = (/\/v1$/.test(base) ? base : `${base}/v1`) + '/audio/transcriptions';
  return u;
}

const TMP = path.join(process.env.DATA_DIR || path.resolve('data'), 'tr-tmp');
const CHUNK = 120; // seconds per piece
let ffmpegOk = null;
const hasFfmpeg = () => (ffmpegOk ??= (() => {
  try {
    return spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
  } catch {
    return false;
  }
})());

/** Any audio or video -> 16 kHz mono 16-bit WAV. */
function toWav(src, dest) {
  return new Promise((resolve, reject) => {
    let err = '';
    const p = spawn('ffmpeg', ['-nostdin', '-loglevel', 'error', '-y', '-i', src, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 'wav', dest], { stdio: ['ignore', 'ignore', 'pipe'] });
    p.stderr.on('data', (d) => (err += d).length > 2000 && (err = err.slice(-2000)));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(/Invalid data|could not find codec|does not contain any stream/i.test(err) ? "That file has no sound Closer Desk can read" : 'Could not read the recording'))));
  });
}

/** Where the samples are in a mono 16-bit PCM WAV, or null for anything else. */
function wavInfo(fd, size) {
  const b = Buffer.alloc(Math.min(size, 65536));
  fs.readSync(fd, b, 0, b.length, 0);
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') return null;
  let o = 12;
  let fmt = null;
  while (o + 8 <= b.length) {
    const id = b.toString('latin1', o, o + 4);
    const n = b.readUInt32LE(o + 4);
    if (id === 'fmt ') fmt = { tag: b.readUInt16LE(o + 8), ch: b.readUInt16LE(o + 10), rate: b.readUInt32LE(o + 12), bits: b.readUInt16LE(o + 22) };
    if (id === 'data') {
      if (!fmt || fmt.tag !== 1 || fmt.ch !== 1 || fmt.bits !== 16) return null;
      const start = o + 8;
      // streamed WAVs often say 0 or 0xFFFFFFFF here: use what's really in the file
      const len = n && start + n <= size ? n : size - start;
      return { rate: fmt.rate, start, len: len - (len % 2) };
    }
    o += 8 + n + (n & 1);
  }
  return null;
}
const readPcm = (fd, w, a, b) => {
  const from = w.start + Math.floor(a * w.rate) * 2;
  const to = Math.min(w.start + w.len, w.start + Math.floor(b * w.rate) * 2);
  const buf = Buffer.alloc(Math.max(0, to - from));
  fs.readSync(fd, buf, 0, buf.length, from);
  return buf;
};
/** The quietest fifth of a second in the 10 seconds before t: a gap between words to cut at. */
function quietCut(fd, w, t) {
  const pcm = readPcm(fd, w, t - 10, t);
  const step = Math.floor(w.rate / 5) * 2;
  let best = t;
  let low = Infinity;
  for (let i = 0; i + step <= pcm.length; i += step) {
    let e = 0;
    for (let j = i; j < i + step; j += 8) e += Math.abs(pcm.readInt16LE(j));
    if (e < low) (low = e), (best = t - 10 + (i + step / 2) / 2 / w.rate);
  }
  return best;
}
const wavOf = (pcm, rate) => {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'latin1');
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8, 'latin1');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'latin1');
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
};
/**
 * The lines of one piece, timed from the start of the recording. Services that give no timestamps
 * (only the text) get it split into sentences spread over the piece by length, so the transcript
 * still follows along roughly.
 */
const r1 = (x) => Math.round(x * 10) / 10;
function segsOf(j, offset = 0, end = null) {
  if (Array.isArray(j.segments) && j.segments.length)
    return j.segments.map((s) => ({ start: r1(s.start + offset), end: r1(s.end + offset), text: String(s.text || '').trim() })).filter((s) => s.text);
  const text = String(j.text || '').trim();
  if (!text) return [];
  const span = Math.max(1, (end ?? offset + (Number(j.duration) || 0)) - offset);
  const parts = text.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g)?.map((x) => x.trim()).filter(Boolean) || [text];
  const total = parts.reduce((n, x) => n + x.length, 0);
  let at = offset;
  return parts.map((x) => {
    const len = (x.length / total) * span;
    const seg = { start: r1(at), end: r1(at + len), text: x };
    at += len;
    return seg;
  });
}
/** Whisper's stuck loops: the same line over and over keeps only its first few. */
function dropRepeats(segs) {
  const out = [];
  let run = 0;
  for (const s of segs) {
    run = out.length && out.at(-1).text.toLowerCase() === s.text.toLowerCase() ? run + 1 : 0;
    if (run < 3) out.push(s);
  }
  return out;
}

/**
 * Send one piece. A hosted service that says "slow down" (429, e.g. Groq's per-minute or per-hour audio
 * limits) is waited out, as long as it asks for (or a growing wait), up to about 20 minutes in all.
 */
// the newer transcription models only answer plain JSON (no timestamps); found out once, then remembered
let plainOnly = false;
async function whisper(file, name) {
  let waited = 0;
  for (let tries = 0; ; tries++) {
    try {
      return await whisperOnce(file, name, plainOnly ? 'json' : 'verbose_json');
    } catch (e) {
      if (!plainOnly && e.status === 400 && /response_format|verbose_json/i.test(e.message)) {
        plainOnly = true;
        console.log('[transcribe] this model has no timestamps; asking for plain text');
        continue;
      }
      if (!e.retryAfter || waited > 20 * 60) throw e;
      const s = Math.min(10 * 60, Math.max(e.retryAfter, 15 * 2 ** tries));
      console.log(`[transcribe] rate limited, trying again in ${s}s`);
      await new Promise((r) => setTimeout(r, s * 1000));
      waited += s;
    }
  }
}

/** POST a file (path, streamed) or a Buffer as multipart, with a long timeout. */
function whisperOnce(file, name, format = 'verbose_json') {
  return new Promise((resolve, reject) => {
    const u = endpoint();
    const b = `----closerdesk${crypto.randomBytes(8).toString('hex')}`;
    const field = (k, v) => `--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`;
    const head = Buffer.from(
      field('model', MODEL()) +
        field('response_format', format) +
        field('language', env.WHISPER_LANGUAGE || 'en') +
        `--${b}\r\nContent-Disposition: form-data; name="file"; filename="${encodeURIComponent(name)}"\r\nContent-Type: application/octet-stream\r\n\r\n`
    );
    const tail = Buffer.from(`\r\n--${b}--\r\n`);
    const size = Buffer.isBuffer(file) ? file.length : fs.statSync(file).size;
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      method: 'POST',
      headers: {
        'content-type': `multipart/form-data; boundary=${b}`,
        'content-length': head.length + size + tail.length,
        ...(env.WHISPER_API_KEY ? { authorization: `Bearer ${env.WHISPER_API_KEY}` } : {})
      },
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
        if (res.statusCode === 401 || res.statusCode === 403) return reject(new Error('The transcription service turned down the key. Check WHISPER_API_KEY.'));
        if (res.statusCode === 429) {
          // seconds it asks us to wait ("retry-after": seconds, or Groq's "x-ratelimit-reset-*": e.g. "7m30s")
          const ra = res.headers['retry-after'];
          const dur = (v) => {
            const m = String(v || '').match(/^(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?$/);
            return m && (m[1] || m[2] || m[3]) ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
          };
          const wait = Number(ra) || dur(res.headers['x-ratelimit-reset-audio-seconds']) || dur(res.headers['x-ratelimit-reset-requests']) || 30;
          return reject(Object.assign(new Error('The transcription service is rate limiting. It tries again by itself; if it keeps happening, your plan may be too small for long calls.'), { retryAfter: Math.ceil(wait) }));
        }
        if (res.statusCode >= 300 || !j) return reject(Object.assign(new Error(j?.detail || j?.error?.message || `The transcription server said ${res.statusCode}`), { status: res.statusCode }));
        resolve(j);
      });
    });
    req.write(head);
    if (Buffer.isBuffer(file)) {
      req.write(file);
      return req.end(tail);
    }
    const rs = fs.createReadStream(file);
    rs.on('error', (e) => req.destroy(e));
    rs.on('end', () => req.end(tail));
    rs.pipe(req, { end: false });
  });
}

// ---------- AssemblyAI ----------
// The whole recording goes up once (no pieces), it's transcribed with speaker labels, and the sentences
// come back with their times and speaker. The copy on AssemblyAI is deleted straight after.
const AAI = () => (env.ASSEMBLYAI_URL || 'https://api.assemblyai.com').replace(/\/+$/, '');
async function aai(pathname, opts = {}) {
  for (let tries = 0; ; tries++) {
    const res = await fetch(AAI() + pathname, { ...opts, headers: { authorization: env.ASSEMBLYAI_API_KEY, ...(opts.headers || {}) } });
    if ((res.status === 429 || res.status >= 500) && tries < 6) {
      const wait = Math.min(300, Number(res.headers.get('retry-after')) || 10 * 2 ** tries);
      console.log(`[transcribe] AssemblyAI said ${res.status}, trying again in ${wait}s`);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const j = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) throw new Error('AssemblyAI turned down the key. Check ASSEMBLYAI_API_KEY.');
    if (!res.ok) throw new Error(`AssemblyAI: ${j.error || j.message || res.status}`);
    return j;
  }
}
/** Stream the recording up (it can be big), with its size. */
function aaiUpload(file) {
  return new Promise((resolve, reject) => {
    const u = new URL(AAI() + '/v2/upload');
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      method: 'POST',
      headers: { authorization: env.ASSEMBLYAI_API_KEY, 'content-type': 'application/octet-stream', 'content-length': fs.statSync(file).size },
      timeout: 60 * 60 * 1000
    });
    req.on('timeout', () => req.destroy(new Error('The upload to AssemblyAI took too long')));
    req.on('error', (e) => reject(new Error(`Couldn't reach AssemblyAI (${e.code || e.message})`)));
    req.on('response', (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (body += d));
      res.on('end', () => {
        let j = {};
        try {
          j = JSON.parse(body);
        } catch {}
        if (res.statusCode === 401 || res.statusCode === 403) return reject(new Error('AssemblyAI turned down the key. Check ASSEMBLYAI_API_KEY.'));
        if (res.statusCode >= 300 || !j.upload_url) return reject(new Error(`AssemblyAI upload: ${j.error || res.statusCode}`));
        resolve(j);
      });
    });
    const rs = fs.createReadStream(file);
    rs.on('error', (e) => req.destroy(e));
    rs.pipe(req);
  });
}
async function assembly(file, fileId) {
  const progress = (n) => db.prepare('UPDATE call_files SET tr_progress = ? WHERE id = ?').run(n, fileId);
  const up = await aaiUpload(file);
  progress(10);
  let t = await aai('/v2/transcript', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ audio_url: up.upload_url, speaker_labels: true, ...(env.ASSEMBLYAI_LANGUAGE ? { language_code: env.ASSEMBLYAI_LANGUAGE } : { language_code: 'en' }) })
  });
  const started = Date.now();
  try {
    while (t.status !== 'completed') {
      if (t.status === 'error') throw new Error(`AssemblyAI: ${t.error || 'the transcript failed'}`);
      if (Date.now() - started > 3 * 60 * 60 * 1000) throw new Error('The transcript took too long');
      await new Promise((r) => setTimeout(r, 5000));
      t = await aai(`/v2/transcript/${t.id}`);
      progress(t.status === 'processing' ? Math.min(95, 20 + Math.round((Date.now() - started) / 3000)) : 15);
    }
    const sent = await aai(`/v2/transcript/${t.id}/sentences`);
    const segments = (sent.sentences || [])
      .map((x) => ({ start: r1(x.start / 1000), end: r1(x.end / 1000), text: String(x.text || '').trim(), ...(x.speaker ? { speaker: String(x.speaker) } : {}) }))
      .filter((x) => x.text);
    return { segments, text: String(t.text || '').trim(), seconds: Math.round(Number(t.audio_duration) || segments.at(-1)?.end || 0) };
  } finally {
    // don't leave the call sitting on AssemblyAI (it deletes the uploaded file too)
    if (t?.id) aai(`/v2/transcript/${t.id}`, { method: 'DELETE' }).catch((e) => console.error('[transcribe] deleting from AssemblyAI:', e.message));
  }
}

let busy = false;
async function work() {
  if (busy || !transcribeOn()) return;
  busy = true;
  try {
    for (;;) {
      const r = db.prepare("SELECT id, call_id FROM call_files WHERE tr_status = 'queued' ORDER BY id LIMIT 1").get();
      if (!r) break;
      db.prepare("UPDATE call_files SET tr_status = 'working', tr_error = NULL, tr_progress = 0 WHERE id = ?").run(r.id);
      const f = getFile(r.call_id, r.id);
      let fd = null;
      let tmp = null;
      try {
        if (!f || !fs.existsSync(f.path)) throw new Error('The recording is gone');
        if (useAssembly()) {
          checkTranscribe(ownerOfCall(r.call_id));
          const got = await assembly(f.path, r.id);
          if (!db.prepare('SELECT 1 FROM call_files WHERE id = ?').get(r.id)) continue; // removed meanwhile
          db.prepare("UPDATE call_files SET tr_status = 'done', tr_text = ?, tr_segments = ?, tr_error = NULL, tr_at = ?, tr_seconds = ? WHERE id = ?").run(
            got.text || '(No speech found)',
            JSON.stringify(got.segments),
            new Date().toISOString(),
            got.seconds,
            r.id
          );
          continue;
        }
        let src = f.path;
        fd = fs.openSync(src, 'r');
        let w = wavInfo(fd, fs.fstatSync(fd).size);
        if (!w && hasFfmpeg()) {
          fs.closeSync(fd);
          fd = null;
          fs.mkdirSync(TMP, { recursive: true });
          tmp = path.join(TMP, `${r.id}.wav`);
          await toWav(src, tmp);
          src = tmp;
          fd = fs.openSync(src, 'r');
          w = wavInfo(fd, fs.fstatSync(fd).size);
        }
        let segments = [];
        let whole = '';
        let seconds = 0;
        if (w) {
          const total = w.len / 2 / w.rate;
          seconds = Math.round(total);
          checkTranscribe(ownerOfCall(r.call_id), seconds); // this month's hours (the owner has no limit)
          for (let a = 0; a < total - 0.2; ) {
            let b = a + CHUNK;
            b = b >= total - 20 ? total : quietCut(fd, w, b);
            const j = await whisper(wavOf(readPcm(fd, w, a, b), w.rate), 'piece.wav');
            segments.push(...segsOf(j, a, b));
            a = b;
            db.prepare('UPDATE call_files SET tr_progress = ? WHERE id = ?').run(Math.min(99, Math.round((a / total) * 100)), r.id);
          }
        } else {
          checkTranscribe(ownerOfCall(r.call_id));
          // no ffmpeg and not a plain WAV: send it whole
          const j = await whisper(f.path, f.name);
          segments = segsOf(j);
          whole = String(j.text || '').trim();
        }
        segments = dropRepeats(segments);
        const text = segments.length ? segments.map((s) => s.text).join(' ') : whole;
        // removed while it was being transcribed: nothing to save
        if (!seconds) seconds = Math.round(segments.at(-1)?.end || 0);
        db.prepare("UPDATE call_files SET tr_status = 'done', tr_text = ?, tr_segments = ?, tr_error = NULL, tr_at = ?, tr_seconds = ? WHERE id = ?").run(
          text || '(No speech found)',
          JSON.stringify(segments),
          new Date().toISOString(),
          seconds,
          r.id
        );
      } catch (e) {
        console.error('[transcribe]', e.message);
        db.prepare("UPDATE call_files SET tr_status = 'error', tr_error = ? WHERE id = ?").run(String(e.message).slice(0, 300), r.id);
      } finally {
        if (fd !== null) fs.closeSync(fd);
        if (tmp) fs.rmSync(tmp, { force: true });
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
  checkTranscribe(ownerOfCall(callId));
  db.prepare("UPDATE call_files SET tr_status = 'queued', tr_error = NULL WHERE id = ? AND tr_status != 'working'").run(f.id);
  work();
}

/** On start: anything a restart cut off goes back in the queue. */
export function startTranscripts() {
  try {
    const n = fixUnknownFiles();
    if (n) console.log(`[transcribe] worked out the type of ${n} attached file(s)`);
  } catch (e) {
    console.error('[transcribe] fixing file types:', e.message);
  }
  if (!transcribeOn()) return;
  fs.rmSync(TMP, { recursive: true, force: true });
  db.prepare("UPDATE call_files SET tr_status = 'queued' WHERE tr_status = 'working'").run();
  setTimeout(work, 5000);
}
