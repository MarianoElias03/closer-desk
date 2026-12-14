import { json, error } from '@sveltejs/kit';
import { setSetting } from '$lib/server/db.js';

// Your own Fathom and Tally API keys. Sent once, stored in your settings, never sent back to a browser.
const KEYS = { fathom: 'fathom.apiKey', tally: 'tally.apiKey' };

export async function PUT({ request }) {
  const b = await request.json().catch(() => ({}));
  const key = KEYS[b.service];
  if (!key) error(400, 'Pick Fathom or Tally');
  const v = String(b.key ?? '').trim();
  if (v && (v.length < 10 || v.length > 400 || /\s/.test(v))) error(400, "That doesn't look like an API key");
  setSetting(key, v);
  return json({ ok: true, connected: !!v });
}
