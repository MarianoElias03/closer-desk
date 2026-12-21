// What's new in Closer Desk, one post per day (newest first). Several updates on the same day go in
// that day's post. Shown at /changelog on the public site.
// Writing a new one: add to today's post if it's there, else put a new post at the top.

export const CHANGELOG = [
  {
    date: '2026-12-21',
    title: 'Instagram per offer, ads next to sales, and Stripe payments on leads',
    intro: 'A big day for Instagram and money: every offer can have its own Instagram account, Meta ad spend sits next to what it turned into, and leads can pay you straight from Closer Desk.',
    items: [
      'Meta ads report: ad spend, cost per booked call, cost per close and return on ad spend, per campaign and per day, for any period.',
      'Instagram automations: a welcome for first DMs, keyword replies, a DM to people who comment a keyword on your posts, and one follow-up before Instagram’s 24-hour window closes.',
      'Stripe: send a payment link or an invoice from a lead. When they pay, the cash on their close updates by itself, refunds come off, and unpaid ones can be chased by email or text.',
      'Each offer can use its own Instagram account, and the Inbox, automations and ads follow the offer you have open.',
      'Insert lead details into any message, with a fallback for leads that don’t have it: “Hey {firstName|mate}”.',
      'Photos, videos, voice messages and shared posts show in Instagram chats. They load live from Instagram and aren’t stored.',
      'Mark someone “Not a lead” so automations and follow-ups leave them alone.',
      'New apps connect Instagram through Meta’s Unified login.',
      'Signed in, the homepage takes you straight to your dashboard, and opening an offer from All offers lands on its dashboard.',
      'Android app: everything in Closer Desk is now one tap away from the home screen (Inbox, Leads, Reporting, Calendar, Teams, Automations, Integrations and Settings), signed in, with uploads, downloads and the mic working inside the app.',
      'Older Instagram messages that only said “[Attachment]” now load their photo or post too.',
      'A public changelog, right here.',
      'Android app: signing in is just your email or username and password. It always connects to Closer Desk securely, with no server address to fill in.',
      'Dial session: after you tap Callback you can add who it was and when to call them back. It’s optional, and saving it adds them to your leads with the callback (on your calendar when you give a time).',
      'Power dial: start it on your call list and each next lead rings by itself after a short countdown, through your phone system. You log the outcome in Closer Desk, and leads without a number are skipped.',
      'Zoom Phone: calls and their recordings now land on the lead too, transcribed like the other phone systems. Add a Zoom app on the Integrations page to switch it on.',
      'A Text button next to Call on every lead: text them from your business number without leaving the page. If no texting number is set up yet, it tells you where to add one.',
      'Email templates (Settings > Email templates): save emails you send often, with files attached, like a post-call brief with the assessment documents. Pick one under Start from when you email a lead and their details fill in.',
      'Day plan (Settings > Business hours): split your day into blocks like admin, focused dialling and sales calls. They show on the Calendar and Today shows what you’re in now and what’s next. They stay in Closer Desk only, so leads can still book those times.',
      'Tasks: set yourself a task on a lead, like sending them the assessment email. It reminds you in your next admin time, at a time you pick, or that morning, on the page and as a notification on your browser and phone. Today has a Tasks panel with what’s due, for the offer you have open or all of them.',
      'Callbacks: the time is now optional. With a time the callback goes on your calendar; with just a day it stays off your calendar and shows as a task on Today for that day.',
      'Tasks: tap anywhere on a task to open its lead or call, tick it off, or reschedule it to another day or time. Callbacks too. The Tasks panel now sits under Dial session on Today.',
      'A Tasks page with everything you have to do, grouped by day. Switch it on with Edit sidebar.',
      'Edit sidebar: drag the tabs into your order and hide the ones you don’t use (also in Settings > Sidebar). It’s saved to your account, so it’s the same everywhere.',
      'Today lines up: both columns end level, and a call that needs an outcome shows its buttons under the name so the name isn’t cut off.',
      'Add a task on Today for a specific day and time, not just your next admin time.',
      'The email box on a lead has a Template dropdown with all your templates, and “New template…” to make one without leaving the email. It goes straight into the email once saved.',
      'A lead’s Tasks box now shows its callbacks too, so you can tick them off or reschedule them right there.',
      'Recordings: drag a recording anywhere onto a call’s page to attach it (straight from your downloads), and the file picker now shows every file, so WAV recordings aren’t hidden.',
      'The call panel’s lead buttons (Call, Text, Email, Open lead) sit together on one line.'
    ]
  },
  {
    date: '2026-12-20',
    title: 'Instagram DMs, phone systems and dictation',
    intro: 'Your messages and calls come into Closer Desk: Instagram DMs in a new Inbox, and calls and texts through the phone system you already use.',
    items: [
      'Inbox: Instagram DMs arrive live with notifications, and you can reply without leaving Closer Desk.',
      'Integrations page: add Aircall, JustCall, Dialpad or Zoom Phone, Instagram, Google, Fathom and more to your account.',
      'Call from inside Closer Desk with your phone system’s dialer. Calls land on the lead with their recording, transcribed and scored.',
      'Two-way texts from your business number, “STOP” opts the lead out, and SMS automations.',
      'Dictation: press the mic on any note box and talk.'
    ]
  },
  {
    date: '2026-12-16',
    title: 'Reporting by any period, and the Android app grows up',
    intro: 'Look at your numbers by day, week, month or year and compare them with any other period.',
    items: [
      'Reporting by day, week, month or year, compared with the period before or the same time last year.',
      'Android app: notifications, a Google Play version, and deleting your account from the app.',
      'Team leaderboard spacing tidied up.'
    ]
  },
  {
    date: '2026-12-15',
    title: 'Teams, profiles, call pages and a public homepage',
    intro: 'The biggest update so far: Closer Desk became somewhere closers work together, with teams, profiles and a page for every call.',
    items: [
      'Teams and organisations with a leaderboard, a timeline of posts, team calls on Meet or Zoom, and invite controls.',
      'Profiles with a photo, bio and public offers; usernames, a first-run setup and a guided tour.',
      'Every call gets its own page with its recording, a transcript you can search, notes and a review against your closer flow.',
      'Shared offers: share a link so others can run your offer, and see the combined numbers.',
      'Quick call panel: mark an outcome and see the lead’s history without leaving the list.',
      'Platform and team reports, business-hours calendar, and closes from a lead’s history.',
      'Transcripts with who’s speaking, offers with packages and prices, and cash with cents.',
      'Public homepage and Docs, personal access keys for your own AI, and Download my data.',
      'No sideways scrolling anywhere, on any screen.'
    ]
  },
  {
    date: '2026-12-14',
    title: 'Open sign-up, Google sign-in and call reviews',
    intro: 'Closer Desk opened up to more closers, each with their own private account.',
    items: [
      'Sign up with email or Continue with Google; each account’s data is private.',
      'Call pages with share links, and team review with timestamped notes.',
      'Pre-call forms with push and email alerts, and a Closer flow page for call reviews.',
      'Email sent through your own Gmail, and transcripts through hosted speech-to-text.',
      'Security headers on every page.'
    ]
  },
  {
    date: '2026-12-08',
    title: 'Why calls ended the way they did',
    intro: 'Every closing outcome now has a reason, so you can see what’s really happening on your calls.',
    items: ['Closing calls: every outcome needs a reason, with a report of the reasons.', 'Bookings: calls you set yourself versus ones that booked in directly.']
  },
  {
    date: '2026-12-07',
    title: 'A better recording player',
    intro: 'Listen back faster and follow along.',
    items: ['Recordings play at any speed with a transcript that follows along, and calls can be filtered by outcome.', 'Working target: see the hourly pace you need for your daily goal.']
  },
  {
    date: '2026-12-04',
    title: 'Recordings with transcripts',
    intro: 'Recordings play right on the call and get a transcript.',
    items: ['Recordings play inline on closing calls and are transcribed.', 'A callback needs a date, so none get lost.']
  },
  {
    date: '2026-12-03',
    title: 'Attach your recordings',
    intro: 'Keep each call’s recording with the call.',
    items: ['Attach a downloaded recording to a call and play it in Closer Desk.']
  },
  {
    date: '2026-12-02',
    title: 'Call lengths',
    intro: 'Book the right amount of time.',
    items: ['Pick a call’s length when booking or adding it.']
  },
  {
    date: '2026-11-30',
    title: 'All offers in one place',
    intro: 'Work several offers and still see the whole picture.',
    items: ['Each offer works from its own account.', 'All offers mode with its own Overall and Calendar.', 'Calls added by hand take their type from the offer.']
  },
  {
    date: '2026-11-27',
    title: 'Email from Closer Desk',
    intro: 'Talk to leads without switching apps.',
    items: ['Email leads from inside Closer Desk, with your signature and two-way history.', 'Calendars and automations: emails that go out by themselves.', 'Next and Previous keep your place after marking a lead.']
  },
  {
    date: '2026-11-24',
    title: 'Prospect scores',
    intro: 'Score each lead so the best ones come first.',
    items: ['Prospect score by category, each out of 5, averaged.', 'The lead timeline shows every update.']
  },
  {
    date: '2026-11-23',
    title: 'Bookings, a work timer and an Android app',
    intro: 'Book calls properly and keep yourself on pace.',
    items: [
      'Book, move and invite guests to calls, with Zoom links and a pre-call email and PDF.',
      'Work timer with a pace target per offer and alerts when you fall behind.',
      'Sign-in, and an Android app that matches callers to your leads.',
      'Callbacks go on your Google Calendar.'
    ]
  },
  {
    date: '2026-11-21',
    title: 'Future callbacks',
    intro: 'A small fix for callbacks.',
    items: ['A callback added by hand takes a future call-back date.']
  },
  {
    date: '2026-11-20',
    title: 'Leads and the dialler',
    intro: 'Import a list, dial down it and log every call.',
    items: [
      'Cold-call lead list with import, a dialler and call linking.',
      'Each lead has its own page with its full history.',
      'Every outcome needs a reason, and contact consent is checked per channel.',
      'Record whether each contact was a call, text or email.',
      'An AI connection (MCP) and a customisable lead table.'
    ]
  },
  {
    date: '2026-11-18',
    title: 'DM leads',
    intro: 'Keep track of who you’re talking to.',
    items: ['Save each DM lead by Instagram handle or name.']
  },
  {
    date: '2026-11-13',
    title: 'DM Setting',
    intro: 'Tracking for appointment setters who work in the DMs.',
    items: ['Pick your role on each offer: DM Setting, SDR or Closing.', 'A tap pad for today’s DMs.']
  },
  {
    date: '2026-11-11',
    title: 'Closer Desk launches',
    intro: 'The sales tracker for closers and appointment setters.',
    items: ['Track dials, bookings, closes and cash.', 'Switch between offers, with stats per offer and an Overall page.']
  }
];
