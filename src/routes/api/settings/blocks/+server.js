import { json, error } from '@sveltejs/kit';
import { setSetting, getSettings } from '$lib/server/db.js';
import { cleanBlocks, parseHours } from '$lib/hours.js';

// your day plan: PUT { blocks: [{ id?, days, start, end, label, kind }] }. Only kept here: it's never sent to
// Google Calendar and never counts as busy, so leads can still book these times.
export async function PUT({ request }) {
  const b = await request.json().catch(() => ({}));
  try {
    const blocks = cleanBlocks(b.blocks, parseHours(getSettings()['calendar.hours']));
    setSetting('calendar.blocks', JSON.stringify(blocks));
    return json({ blocks });
  } catch (e) {
    error(400, e.message);
  }
}
