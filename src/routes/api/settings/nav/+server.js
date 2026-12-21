import { json, error } from '@sveltejs/kit';
import { setSetting } from '$lib/server/db.js';

// your sidebar: PUT { order: [href...], hidden: [href...] }. Today and Settings can't be hidden.
const HREF = /^\/[a-z/-]{1,40}$/;
const LOCKED = ['/dashboard', '/settings'];
export async function PUT({ request }) {
  const b = await request.json().catch(() => ({}));
  if (!Array.isArray(b.order) || !Array.isArray(b.hidden)) error(400, 'Nothing to save');
  const order = [...new Set(b.order.filter((h) => HREF.test(h)))].slice(0, 30);
  const hidden = [...new Set(b.hidden.filter((h) => HREF.test(h) && !LOCKED.includes(h)))].slice(0, 30);
  setSetting('nav.layout', JSON.stringify({ order, hidden }));
  return json({ order, hidden });
}
