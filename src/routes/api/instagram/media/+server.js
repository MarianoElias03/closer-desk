import { json } from '@sveltejs/kit';
import { liveMedia } from '$lib/server/instagram.js';

// a chat's photos, videos and links, loaded live from Instagram (never stored): ?peer=
export async function GET({ url }) {
  try {
    return json({ media: await liveMedia(url.searchParams.get('peer') || '') });
  } catch {
    return json({ media: {} });
  }
}
