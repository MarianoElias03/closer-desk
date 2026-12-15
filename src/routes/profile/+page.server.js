import { identityOf } from '$lib/server/identity.js';

// Edit profile: your own username and names (never "view as")
export const load = ({ locals }) => ({ me: identityOf(locals.user.id) });
