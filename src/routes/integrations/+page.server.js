import { catalog } from '$lib/server/integrations.js';

export function load() {
  return { plugins: catalog() };
}
