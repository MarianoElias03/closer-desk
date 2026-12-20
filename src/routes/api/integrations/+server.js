import { json, error } from '@sveltejs/kit';
import { catalog } from '$lib/server/integrations.js';
import { installPhone, removePhone, PROVIDERS } from '$lib/server/phone/index.js';
import { logError } from '$lib/server/admin.js';

export function GET() {
  return json({ plugins: catalog() });
}

// add (or update) a phone system: { key, fields }
export async function POST({ request, url, locals }) {
  const { key, fields } = await request.json().catch(() => ({}));
  if (!PROVIDERS[key]) error(400, 'Unknown integration');
  try {
    const r = await installPhone(key, fields || {}, process.env.ORIGIN || url.origin);
    return json({ ok: true, ...r, plugins: catalog() });
  } catch (e) {
    logError(e, { userId: locals.user?.id, path: `/api/integrations (${key})` });
    error(400, e.message);
  }
}

// remove: ?key=aircall
export async function DELETE({ url }) {
  const key = url.searchParams.get('key');
  if (!PROVIDERS[key]) error(400, 'Unknown integration');
  await removePhone(key);
  return json({ ok: true, plugins: catalog() });
}
