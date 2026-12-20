import { json, error } from '@sveltejs/kit';
import { catalog } from '$lib/server/integrations.js';
import { installPhone, removePhone, PROVIDERS, hookUrlFor } from '$lib/server/phone/index.js';
import { installStripe, removeStripe } from '$lib/server/stripe.js';
import { logError } from '$lib/server/admin.js';

export function GET({ locals }) {
  return json({ plugins: catalog(locals.offer?.id) });
}

// add (or update) a phone system: { key, fields }
export async function POST({ request, url, locals }) {
  const { key, fields } = await request.json().catch(() => ({}));
  if (!PROVIDERS[key] && key !== 'stripe') error(400, 'Unknown integration');
  const origin = (process.env.ORIGIN || url.origin).replace(/\/$/, '');
  try {
    const r = key === 'stripe' ? await installStripe(fields || {}, (t) => `${origin}/api/hooks/stripe?k=${t}`) : await installPhone(key, fields || {}, origin);
    return json({ ok: true, ...r, plugins: catalog(locals.offer?.id) });
  } catch (e) {
    logError(e, { userId: locals.user?.id, path: `/api/integrations (${key})` });
    error(400, e.message);
  }
}

// remove: ?key=aircall
export async function DELETE({ url, locals }) {
  const key = url.searchParams.get('key');
  if (!PROVIDERS[key] && key !== 'stripe') error(400, 'Unknown integration');
  await (key === 'stripe' ? removeStripe() : removePhone(key));
  return json({ ok: true, plugins: catalog(locals.offer?.id) });
}
