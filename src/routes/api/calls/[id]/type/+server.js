import { json, error } from '@sveltejs/kit';
import { db } from '$lib/server/db.js';

// a call's type: { type: 'closing' | 'sdr' }. Only closing calls are scored against your closer flow.
// The guard has checked the call is yours.
export async function PUT({ params, request }) {
  const b = await request.json().catch(() => ({}));
  if (!['closing', 'sdr'].includes(b.type)) error(400, 'Pick closing or dialling');
  db.prepare('UPDATE calls SET call_type = ? WHERE id = ?').run(b.type, params.id);
  return json({ type: b.type });
}
