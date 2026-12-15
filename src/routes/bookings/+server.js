import { redirect } from '@sveltejs/kit';

// old address: /reporting/bookings now (links in emails, bookmarks and the Android app keep working)
export const GET = ({ url }) => redirect(308, `/reporting/bookings${url.search}`);
