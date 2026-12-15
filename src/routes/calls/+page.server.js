import { redirect } from '@sveltejs/kit';
// Calls now lives inside the Closing tab; old links (?f=needs, ?open=<id>) still work
export function load({ url }) {
  if (url.searchParams.get('open')) redirect(308, `/calls/${encodeURIComponent(url.searchParams.get('open'))}`);
  redirect(308, `/reporting/closing${url.search}#calls`);
}
