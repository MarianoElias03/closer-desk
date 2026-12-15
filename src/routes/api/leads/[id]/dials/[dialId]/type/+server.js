import { json, error } from '@sveltejs/kit';
import { db } from '$lib/server/db.js';

// a call in a lead's history: { type: 'sdr' | 'closing' } (the guard has checked it's yours)
export async function PUT({ params, request }) {
  const b = await request.json().catch(() => ({}));
  if (!['closing', 'sdr'].includes(b.type)) error(400, 'Pick closing or dialling');
  db.prepare('UPDATE lead_dials SET call_type = ? WHERE id = ?').run(b.type, Number(params.dialId));
  return json({ type: b.type });
}
