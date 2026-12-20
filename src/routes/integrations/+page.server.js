import { catalog } from '$lib/server/integrations.js';

export function load({ locals }) {
  return { plugins: catalog(locals.offer?.id) };
}
