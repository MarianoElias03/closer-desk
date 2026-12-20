// Small helpers the phone adapters share.

/** A phone number in E.164 (+61412345678). Australian local numbers (04..., 07...) get +61. */
export function e164(p, country = process.env.DEFAULT_COUNTRY_CODE || '61') {
  const s = String(p || '').trim();
  if (!s) return '';
  const digits = s.replace(/\D/g, '');
  if (!digits) return '';
  if (s.startsWith('+')) return '+' + digits;
  if (s.startsWith('00')) return '+' + digits.slice(2);
  if (digits.startsWith(country) && digits.length > 9) return '+' + digits;
  if (digits.startsWith('0')) return `+${country}${digits.slice(1)}`;
  return '+' + digits;
}

/** fetch + JSON with a readable error that names the provider. */
export async function api(name, url, opts = {}) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  let j = {};
  try {
    j = text ? JSON.parse(quoteBigInts(text)) : {};
  } catch {
    j = { raw: text.slice(0, 300) };
  }
  if (!r.ok) {
    const msg = j.message || j.error?.message || (typeof j.error === 'string' ? j.error : '') || j.errors?.[0]?.message || j.raw || `HTTP ${r.status}`;
    console.error(`[${name}]`, opts.method || 'GET', url.replace(/\?.*/, ''), r.status, text.slice(0, 400));
    const e = new Error(`${name}: ${msg}`);
    e.status = r.status;
    throw e;
  }
  return j;
}

/** JSON.parse loses digits on 64-bit ids (Dialpad sends them): quote any integer of 16+ digits first. */
export const quoteBigInts = (text) => String(text).replace(/([:[,]\s*)(-?\d{16,})(?=\s*[,\]}])/g, '$1"$2"');

export const isoFrom = (v) => {
  if (v == null || v === '') return new Date().toISOString();
  if (typeof v === 'number' || /^\d+$/.test(String(v))) {
    const n = Number(v);
    return new Date(n < 1e12 ? n * 1000 : n).toISOString();
  }
  const d = Date.parse(String(v).replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isFinite(d) ? new Date(d).toISOString() : new Date().toISOString();
};
