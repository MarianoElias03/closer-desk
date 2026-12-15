import { json, error } from '@sveltejs/kit';
import { setSetting } from '$lib/server/db.js';
import { cleanHours } from '$lib/hours.js';

// your business hours: PUT { start: 'HH:MM', end: 'HH:MM' }
export async function PUT({ request }) {
  const b = await request.json().catch(() => ({}));
  try {
    const h = cleanHours(b);
    setSetting('calendar.hours', JSON.stringify(h));
    return json({ hours: h });
  } catch (e) {
    error(400, e.message);
  }
}
