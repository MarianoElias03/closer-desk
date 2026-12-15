import fs from 'node:fs';
import { error } from '@sveltejs/kit';
import { photoFile } from '$lib/server/profile.js';

// someone's profile photo (signed in only). The ?v= in its address changes when it does, so it can be cached.
export function GET({ params }) {
  const f = photoFile(params.id);
  if (!f) error(404, 'No photo');
  return new Response(fs.readFileSync(f.path), { headers: { 'content-type': f.type, 'cache-control': 'private, max-age=31536000, immutable' } });
}
