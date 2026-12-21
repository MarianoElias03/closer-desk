import { connections } from './sync.js';
import { mailAccounts, mailReady } from './mail.js';
import { tallyReady } from './forms.js';
import { zoomConnected } from './zoom.js';
import { igStatus } from './instagram.js';
import { PROVIDERS, phoneInstall, manualHookUrl } from './phone/index.js';
import { stripeInstall, reminderSettings } from './stripe.js';
import { igAccountFor, igAccounts } from './instagram.js';

/**
 * The Integrations page: every plugin an account can add, grouped, with whether it's on for this account.
 * Phone systems are set up right on the page; the older connections keep their own setup (in Settings or
 * the Inbox) and the card links there.
 */
const PHONE_BLURB = {
  aircall: 'Call from inside Closer Desk with the Aircall dialer. Calls and their recordings land on the lead, and texts from your Aircall number go both ways in the Inbox.',
  justcall: 'Call with the JustCall dialer inside Closer Desk. Calls, recordings and texts from your JustCall numbers come back onto the lead and into the Inbox.',
  dialpad: 'Dialpad’s mini dialer inside Closer Desk. Calls, recordings and texts from your Dialpad number come back onto the lead and into the Inbox.',
  zoomphone: 'Call buttons open the call in your Zoom app, from your Zoom Phone number. Add a Zoom app and calls and their recordings land on the lead too. Texts aren’t available for Zoom Phone.'
};
const PHONE_CAPS = {
  aircall: ['Calls in app', 'Texts', 'Recordings', 'Call logging'],
  justcall: ['Calls in app', 'Texts', 'Recordings', 'Call logging'],
  dialpad: ['Calls in app', 'Texts', 'Recordings', 'Call logging'],
  zoomphone: ['Calls (Zoom app)', 'Recordings', 'Call logging']
};

export function catalog(offerId) {
  const conn = connections();
  const ig = igStatus(offerId);
  const igAll = igAccounts();
  const fbHere = igAccountFor(offerId)?.mode === 'fb';
  const phone = phoneInstall();
  const google = mailAccounts();
  const list = [
    ...Object.values(PROVIDERS).map((a) => ({
      key: a.key,
      name: a.name,
      category: 'Calling and texts',
      blurb: PHONE_BLURB[a.key],
      caps: PHONE_CAPS[a.key],
      kind: 'phone',
      fields: a.fields.map(({ key, label, secret, optional }) => ({ key, label, secret: !!secret, optional: !!optional })),
      help: a.help,
      webhookHelp: a.webhookHelp || null,
      installed: phone?.key === a.key,
      account: phone?.key === a.key ? phone.account : '',
      hookUrl: phone?.key === a.key ? manualHookUrl(a.key) : null
    })),
    {
      key: 'instagram',
      name: 'Instagram',
      category: 'Messaging',
      blurb: 'Your Instagram DMs in the Inbox, with notifications, and the conversation on the lead whose contact is their @handle.',
      caps: ['DMs', 'Replies', 'Notifications'],
      kind: 'link',
      href: '/inbox',
      action: ig.connected ? 'Open Inbox' : 'Connect',
      installed: igAll.length > 0,
      account: igAll.map((a) => `@${a.username}`).join(', '),
      unavailable: !ig.configured && !ig.connected ? 'Not switched on for this site yet' : null
    },
    {
      key: 'stripe',
      name: 'Stripe',
      category: 'Payments',
      blurb: 'Send payment links and invoices from a lead. Payments land on the lead and set the cash on their close to what was actually paid, with reminders for unpaid ones.',
      caps: ['Payment links', 'Invoices', 'Auto cash', 'Reminders'],
      kind: 'stripe',
      fields: [
        { key: 'secretKey', label: 'Secret or restricted key', secret: true },
        { key: 'currency', label: 'Currency (e.g. AUD)', secret: false, optional: true, placeholder: 'AUD' }
      ],
      help: 'In Stripe go to Developers, API keys. A restricted key is safest: give it write access to Customers, Invoices, Payment Links, Prices, Products and Webhook Endpoints, and read access to Checkout Sessions and Charges.',
      installed: !!stripeInstall(),
      account: stripeInstall()?.account || '',
      reminders: stripeInstall() ? reminderSettings() : null
    },
    {
      key: 'metaads',
      name: 'Meta ads',
      category: 'Messaging',
      blurb: 'Ad spend, reach and results from your Meta ad account next to your bookings, closes and cash: cost per booked call, cost per close, return on ad spend.',
      caps: ['Spend', 'Cost per close', 'ROAS'],
      kind: 'link',
      href: fbHere ? '/reporting/ads' : '/inbox',
      action: fbHere ? 'Open Ads report' : 'Connect via Instagram',
      installed: fbHere,
      account: '',
      unavailable: !ig.configured && !ig.connected ? 'Not switched on for this site yet' : null
    },
    {
      key: 'google',
      name: 'Google',
      category: 'Email and calendar',
      blurb: 'Send and log emails from your Gmail, pull booked calls from Google Calendar, and add Google Meet links to bookings.',
      caps: ['Gmail', 'Calendar', 'Meet'],
      kind: 'link',
      href: '/settings#email',
      action: google.length ? 'Manage' : 'Connect',
      installed: google.length > 0 || conn.calendar,
      account: google.map((a) => a.email).join(', '),
      unavailable: !mailReady() && !google.length ? 'Not switched on for this site yet' : null
    },
    {
      key: 'zoom',
      name: 'Zoom meetings',
      category: 'Email and calendar',
      blurb: 'A Zoom meeting for every booking, made for you.',
      caps: ['Meeting links'],
      kind: 'link',
      href: '/settings#meetings',
      action: zoomConnected() ? 'Manage' : 'Set up',
      installed: zoomConnected(),
      account: ''
    },
    {
      key: 'fathom',
      name: 'Fathom',
      category: 'Recordings',
      blurb: 'Fathom recordings and AI summaries matched to your calls.',
      caps: ['Recordings', 'Summaries'],
      kind: 'link',
      href: '/settings#connections',
      action: conn.fathom ? 'Manage' : 'Set up',
      installed: conn.fathom,
      account: ''
    },
    {
      key: 'tally',
      name: 'Tally',
      category: 'Forms',
      blurb: 'Pre-call form answers on the call, with alerts for new ones.',
      caps: ['Pre-call forms'],
      kind: 'link',
      href: '/settings#connections',
      action: tallyReady() ? 'Manage' : 'Set up',
      installed: tallyReady(),
      account: ''
    }
  ];
  return list;
}
