import { redirect, json, error } from '@sveltejs/kit';
import { startScheduler } from '$lib/server/sync.js';
import { startAutomations } from '$lib/server/automations.js';
import { startIgAutomations } from '$lib/server/instagram.js';
import { startStripeReminders } from '$lib/server/stripe.js';
import { startTaskReminders } from '$lib/server/tasks.js';
import { startTranscripts } from '$lib/server/transcribe.js';
import { startForms } from '$lib/server/forms.js';
import { resolveOffer, asUser } from '$lib/server/db.js';
import { rememberOffer } from '$lib/server/offerCookie.js';
import { sessionUser, tokenFrom } from '$lib/server/auth.js';
import { allowed } from '$lib/server/guard.js';
import { logError } from '$lib/server/admin.js';
startScheduler();
startAutomations();
startIgAutomations();
startStripeReminders();
startTaskReminders();
startTranscripts();
startForms();

// open without signing in: the sign-in page and its API, the invite page, the MCP endpoint (Alfred has
// its own token) and signature images (random ids), so email previews can load them
const OPEN = [
  /^\/(login|join|reset|terms|privacy|delete-account)\/?$/,
  // the public homepage (/) and docs; /about is the old address of the homepage
  /^\/$/,
  /^\/(about|docs|changelog)(\/.*)?$/,
  /^\/api\/auth\/(login|setup|status|join|signup|forgot|reset|google|username)$/,
  /^\/api\/google\/callback$/,
  // Meta's Instagram webhook (signed with the app secret)
  /^\/api\/instagram\/webhook$/,
  // calls and texts from phone systems (Aircall, JustCall, Dialpad); ?k= is the install's secret token
  /^\/api\/hooks\/phone$/,
  // Stripe payments (?k= per account, signed with the endpoint secret)
  /^\/api\/hooks\/stripe$/,
  /^\/mcp\/?$/,
  /^\/api\/mail-images\/[a-f0-9]{24}$/
];
// what a new account can reach before it has a username and names, and its first offer (the welcome
// page sets those up). Joining a team (or an organisation, which brings its offer) works too.
const SETUP_OK = [
  /^\/(welcome|verify|terms|privacy|docs|changelog|teams\/join|offers\/join)\/?$/,
  /^\/api\/offers\/join$/,
  /^\/$/,
  /^\/api\/(onboarding|profile)(\/.*)?$/,
  /^\/api\/auth\/.+$/,
  /^\/api\/avatars\/.+$/,
  /^\/api\/teams\/?$/
];
// what an account that hasn't confirmed its email yet can still reach
const UNVERIFIED_OK = [/^\/(verify|terms|privacy)\/?$/, /^\/api\/auth\/(verify|logout|status|email)$/];

// Security headers on every page and API answer (the Content-Security-Policy is set in svelte.config.js)
const HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(self "https://workspace.aircall.io" "https://app.justcall.io" "https://dialpad.com"), autoplay=(self "https://workspace.aircall.io" "https://app.justcall.io" "https://dialpad.com"), geolocation=(), payment=(), usb=()',
  // allow-popups: phone dialers (Aircall) sign in through a pop-up that must stay linked to the page
  'cross-origin-opener-policy': 'same-origin-allow-popups'
};
export async function handle({ event, resolve }) {
  const res = await handleRequest({ event, resolve });
  try {
    for (const [k, v] of Object.entries(HEADERS)) if (!res.headers.has(k)) res.headers.set(k, v);
    // HTTPS only from now on (a year). Not on plain http, so local testing still works.
    if (event.url.protocol === 'https:' || event.request.headers.get('x-forwarded-proto') === 'https') res.headers.set('strict-transport-security', 'max-age=31536000');
  } catch {} // a response with fixed headers (rare): leave it
  return res;
}

// a call's share link (/s/<token>) and its recordings: open to anyone with the link, signed in or not, and
// always shown as a visitor (no account, no menu). The token is checked inside.
const SHARED = /^\/(api\/)?s\/[\w-]+(\/|$)/;

async function handleRequest({ event, resolve }) {
  const path = event.url.pathname;
  if (SHARED.test(path)) {
    event.locals.user = null;
    const res = await resolve(event);
    try {
      res.headers.set('x-robots-tag', 'noindex, nofollow');
    } catch {}
    return res;
  }
  const user = sessionUser(tokenFrom(event.request, event.cookies));
  event.locals.user = user;
  if (!user) {
    if (!OPEN.some((r) => r.test(path))) {
      if (path.startsWith('/api/')) return json({ message: 'Sign in first' }, { status: 401 });
      redirect(303, `/login?next=${encodeURIComponent(path + event.url.search)}`);
    }
    return resolve(event);
  }
  if (user.needsVerify && !user.viewAs && !UNVERIFIED_OK.some((r) => r.test(path))) {
    if (path.startsWith('/api/')) return json({ message: 'Confirm your email first' }, { status: 403 });
    redirect(303, '/verify');
  }
  const setup = !user.viewAs && !SETUP_OK.some((r) => r.test(path));
  if (user.needsProfile && setup) {
    if (path.startsWith('/api/')) return json({ message: 'Finish setting up your account first' }, { status: 409 });
    redirect(303, '/welcome');
  }
  // Whose data this request sees: your own, or (an admin using "view as") the account you opened.
  // The admin pages always run as you.
  const adminPath = /^\/(api\/)?admin(\/|$)/.test(path);
  const dataUser = !adminPath && user.viewAs ? user.viewAs.id : user.id;
  event.locals.dataUserId = dataUser;
  return asUser(dataUser, () => {
    if (!allowed(event.route.id, event.params)) {
      if (path.startsWith('/api/')) return json({ message: 'Not found' }, { status: 404 });
      error(404, 'Not found');
    }
    // the Android app says which offer a call is about with X-Offer; browsers use the offer cookie
    // a link can open a page on another of your offers with ?offer=<id> (task reminders, Today): it becomes the open offer
    const linked = (!path.startsWith('/api/') && Number(event.url.searchParams.get('offer'))) || null;
    const pick = Number(event.request.headers.get('x-offer')) || linked || Number(event.cookies.get('offer')) || null;
    event.locals.offer = resolveOffer(pick);
    if (linked && event.locals.offer?.id === linked && Number(event.cookies.get('offer')) !== linked) rememberOffer(event.cookies, linked);
    // a new account makes its first offer on the welcome page before anything else opens
    if (!event.locals.offer && setup) {
      if (path.startsWith('/api/')) return json({ message: 'Create your first offer first' }, { status: 409 });
      redirect(303, '/welcome');
    }
    return resolve(event);
  });
}

// Anything that throws ends up in the admin console's error list, with who hit it and where.
export function handleError({ error: e, event, status }) {
  if (status !== 404) logError(e, { userId: event.locals?.user?.id ?? null, path: event.url?.pathname || '' });
  return { message: status === 404 ? 'Not found' : 'Something went wrong. It has been logged.' };
}
