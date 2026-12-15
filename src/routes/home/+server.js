import { redirect } from '@sveltejs/kit';

// old address: /dashboard now (links in emails, bookmarks and the Android app keep working)
export const GET = ({ url }) => redirect(308, `/dashboard${url.search}`);
