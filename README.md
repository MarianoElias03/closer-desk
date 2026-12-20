# Closer Desk

A sales tracker for SDRs and closers who are tired of typing dial counts into a spreadsheet mid-session.

I built it for my own appointment-setting and closing work at a fitness coaching business. It replaces the Google Sheet I used to log every day. It also connects the parts the sheet never could: my calendar, my call recordings and my numbers.

Built with an AI coding agent, then deployed to my homelab in a container of its own.

![Today: tap a plate after every dial, and see today's calls](docs/today.png)

## What it does

### Dialling and leads

- **One-tap dial counter.** Five big buttons for the outcome of each dial: no answer, booked, not interested, callback, wrong number. Keys 1 to 5 work mid-session, and Z undoes. Totals, spoken-with and pick-up rate update as you go.
- **Daily logs for dialling and closing.** One editable row per day, in the same layout as the spreadsheet it replaced. Totals and rates are worked out with the same formulas the sheet used, so the numbers match.
- **Leads with a full history.** Every contact, note, booked call and recording sits on the lead's timeline. A side panel opens a lead from any list, with a note box, and booked calls make a lead by themselves.
- **Instagram DMs in an Inbox.** Connect a business or creator Instagram account and its DMs arrive live (with a notification). Reply from the Inbox, or from a lead's page when the lead's contact is their @handle. Instagram only allows replies within 24 hours of the person's last message; nobody can be messaged first.
- **Integrations page.** A marketplace of plugins each account switches on for itself: phone systems (Aircall, JustCall, Dialpad, Zoom Phone), Instagram, Google, Zoom meetings, Fathom and Tally.
- **Calls and texts through your phone system.** Call buttons open your phone system's dialer inside Closer Desk. Each call lands on the lead with that number, with its length and recording (transcribed and scored like an upload). A dial-pad outcome logged straight after joins that entry. Texts from your business number go both ways in the Inbox and on the lead's history; "STOP" switches the lead's texts off, and SMS automations send through it.
- **Meta ads report.** Reporting > Ads reads the ad account shared with the Instagram connection: spend, reach, clicks and results per campaign, against the offer's booked calls, shows, closes and cash (cost per booked call, cost per close, return on ad spend).
- **Instagram automations.** A welcome for first DMs, keyword replies, a DM to people who comment a keyword on your posts, and one follow-up before the 24-hour window closes; each can add the person as a lead.
- **Stripe.** Payment links (sent by text or email) and invoices (Stripe emails them) from a lead. Payments land on the lead, the cash on their close becomes the total actually paid (refunds come off), and unpaid ones can be chased by email or text, by hand or on a schedule.
- **Dictation in note boxes.** The mic button on any note box types what you say (Chrome, Edge and Safari).
- **Pre-call box and prospect score.** Each offer can have its own pre-call checklist, sums and questions, plus a PDF and email to send before the call. Either can be switched off per offer.

### Calls

- **Calls pulled from Google Calendar.** Any event whose title matches your keywords (for example "Discovery Call") becomes a call, with the lead's name, phone, email and join link.
- **Fathom recordings attached to each call.** Recordings are matched by meeting link, title or guest email. Each call shows the AI summary and action items, with a link to watch. You can also attach your own recordings.
- **A quick panel for every call.** Clicking a call in a list opens a side panel with the call, the outcome buttons and the lead's history, so you can mark it off without leaving the list. **Open call page** goes to the full page.
- **A page for every call.** One recording at a time, with a transcript that follows along and can be searched, the call review, and everything you can change. Press **Note** while a recording plays to mark that moment. Someone with several calls gets a "Calls with ..." list to jump between them.
- **Transcripts with who's speaking.** AssemblyAI gives real word timings and speaker labels. Any OpenAI-compatible Whisper API works too.
- **Outcomes per call, rolled into the day.** Log no-show, closed, not interested, callback or unqualified, each with its reason. A close records the package sold and the cash collected (cents included), using the services and prices set on the offer.
- **Week calendar.** Each call is coloured by its outcome, so you can see at a glance which calls are still unlogged.

### Reporting

- **One Reporting tab** with Dialling, Closing, Bookings (where calls came from, and pre-call forms to look at), Closer flow (how your calls score phase by phase) and Feedback.
- **Feedback.** Notes and reviews other people leave on your calls, with Acknowledge all. A bubble on Reporting and a banner on the call show what's new. You also get an email saying who reviewed which call, never what they wrote, at most one an hour per call. It can be switched off in Settings.

### Sharing and teams

- **Share links.** A read-only link to one recording, so a coach can listen without an account. Guests can leave notes under a screen name (each author gets their own colour) and score the call against your closer flow. The link never shows contact details, form answers, cash or your call notes. You can make a new link or stop it at any time.
- **Teams.** A leaderboard of everyone's calls, closes and cash (only the totals from the offers each person picks), then a timeline where members post, like and comment, and calls put up for review. A bubble on Teams shows what's new.
- **Team review.** Put a call up for review in a team. Teammates can listen and leave feedback at moments in the recording, and you get a notification for each note.
- **Organisations.** A team built around one of your offers. Everyone who joins gets their own copy of it, while their leads and calls stay their own. The packages, keywords, pre-call box and scoring are locked for closers. Only the owner and admins can change them, and their changes reach every copy. Someone who leaves keeps their copy, and gets it back if they rejoin.
- **Team settings.** Everyone picks which of their offers count. The owner and admins also set the name and the most people allowed, and manage closers. Only the owner can make admins or delete the team.

### Accounts

- **Sign-up with email or Google**, 6-digit email codes, forgot password, and per-account limits on storage and transcripts.
- **Profiles** with a photo or icon, a name and a bio, shown to your team.
- **Your own AI.** Make a personal access key in Settings to connect an assistant over MCP, read only or read and write. **Download my data** exports everything on your account.
- **A public homepage and Docs page** for people who aren't signed in.

![Call details with the Fathom summary](docs/call-recording.png)

| Closing (dark mode) | Calendar (dark mode) |
| --- | --- |
| ![Closing](docs/closing-dark.png) | ![Calendar](docs/calendar-dark.png) |

## The numbers it tracks

| Dialling | Closing |
| --- | --- |
| Total leads = no answer + booked + not interested + callback + wrong number | Calls = no show + closed + not interested + callback + unqualified |
| Pick-up rate = spoken with ÷ total leads | Conversion = closed ÷ calls |
| Booking rate = booked ÷ total leads | No-show rate = no shows ÷ calls |
| Bookings per lead spoken to | Close rate on calls that showed |
| Bookings and dials per day worked | Cash collected, cash per day and sales per day |

"Days worked" defaults to the days with something logged. You can override it for each month.

## Stack

- SvelteKit 2 and Svelte 5 with runes, served by `adapter-node`
- SQLite through `better-sqlite3`
- Google Calendar API (OAuth refresh token, read only) and the Fathom external API
- No UI framework. The design is "bumper plates on chalk": one variable font (Archivo, using its width axis for the scoreboard numbers), with outcome colours borrowed from competition weight plates.
- Light and dark themes, works on a phone, and respects reduced-motion settings

## Run it

```bash
npm install
cp .env.example .env   # optional: add Google + Fathom credentials
npm run dev
```

Try it with made-up data and no accounts connected:

```bash
DATA_DIR=demo-data node scripts/demo-seed.js
DATA_DIR=demo-data NO_SYNC=1 npm run dev
```

Production build: `npm run build`, then `node build`. Set `PORT`, `HOST` and `DATA_DIR` as needed. `deploy/` has the systemd unit and the script I use to ship it to a Proxmox LXC container.

## Configuration

| Variable | Purpose |
| --- | --- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` | Read your primary Google Calendar |
| `GOOGLE_REDIRECT_URI` | Turns on "Continue with Google" and Connect Google in Settings. It ends in `/api/google/callback` |
| `GOOGLE_MAIL_SYNC` | Set to `0` to ask Google only for sending mail, not reading it (reading needs Google's paid security review for other people's accounts) |
| `APP_URL` | The site's public address, used for links in emails, invites and share links (falls back to `ORIGIN`) |
| `FATHOM_API_KEY` | Pull recordings, summaries and action items |
| `TALLY_API_KEY` | Pull pre-call form answers from Tally |
| `OWNER_NAME` | Name used in the greeting on the Today page |
| `FIRST_OFFER_NAME`, `FIRST_OFFER_INDUSTRY` | Name and industry of the offer made on first start (default "My offer") |
| `PRECALL_VIDEO` | The video link sent with pre-call info until one is set in Settings |
| `DATA_DIR` | Where the SQLite database lives (default `./data`) |
| `ASSEMBLYAI_API_KEY` | Transcribe call recordings with AssemblyAI: real word timings and who's speaking. Used ahead of Whisper when set |
| `ASSEMBLYAI_LANGUAGE` | Spoken language for AssemblyAI (default `en`) |
| `WHISPER_URL`, `WHISPER_MODEL` | Transcribe call recordings with any OpenAI-compatible API: your own Whisper server, Groq (`https://api.groq.com/openai/v1`, `whisper-large-v3`) or OpenAI (`https://api.openai.com/v1`, `whisper-1`). Leave empty to switch transcripts off. Needs `ffmpeg`. |
| `WHISPER_API_KEY` | Key for a hosted transcription service (not needed for your own server) |
| `WHISPER_LANGUAGE` | Spoken language of the calls (default `en`) |
| `SIGNUP_MODE` | Who can make an account: `open` (default), `invite` or `closed`. The admin can change it in Admin, and that choice stays through restarts |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE` | Sends sign-up codes, password resets and call review emails (Gmail: `smtp.gmail.com`, port 465, an app password). Without it emails only go to the log |
| `MAIL_FROM` | The sender people see, for example `Closer Desk <hello@example.com>` |
| `GMAIL_SERVICE_ACCOUNT`, `GMAIL_SENDER` | Sends those emails through the Gmail API instead (a Workspace service account key with domain-wide delegation for `gmail.send`). Use this where the host blocks mail ports, like DigitalOcean |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | Cloudflare Turnstile bot check on sign-up and forgot password |
| `LIMIT_STORAGE_GB`, `LIMIT_TRANSCRIBE_HOURS` | Per-account limits on stored recordings and monthly transcripts (default 5 GB and 10 hours; the first account has none) |
| `OPERATOR_NAME`, `CONTACT_EMAIL` | Who runs the site, shown on the terms and privacy pages |
| `NO_SYNC` | Set to turn off the 10-minute background sync |
| `CLOSER_MCP_TOKEN` | The server's own key for the MCP endpoint, for the first account (at least 24 characters). Personal access keys work without it |
| `FIREBASE_SERVICE_ACCOUNT` | Notifications on the Android app: the Firebase project's service account key (a path to the .json, or the JSON). Everything that notifies a browser also goes to signed-in phones |
| `FIREBASE_ANDROID_CONFIG` | The app's `google-services.json` from Firebase (a path, or the JSON). The app fetches what it needs from the server, so it isn't built into the app |
| `META_APP_ID`, `META_APP_SECRET`, `IG_CONFIG_ID` | Instagram DMs with Unified login (new Meta apps): the app's ID and secret, and the Facebook Login for Business configuration ID (see "Instagram DMs" below) |
| `IG_APP_ID`, `IG_APP_SECRET` | Instagram DMs for older apps with Instagram login, instead of `IG_CONFIG_ID` |
| `IG_WEBHOOK_TOKEN` | Any long random string; the same one goes in the Meta app's webhook "Verify token" |
| `IG_HUMAN_AGENT` | `1` only once Meta has approved the Human Agent feature: replies allowed up to 7 days instead of 24 hours |
| `LEGAL_UPDATED` | The "last updated" date on the terms and privacy pages |

For testing, `MAIL_STUB=1` and `AUTOMATION_MAIL_STUB=1` log emails instead of sending them, and `NO_AUTOMATIONS=1` stops the automation timer.

The keywords that decide which calendar events count as sales calls are set in the app, under Settings.

## Phone systems

Each account adds its own under Integrations by pasting its API keys. Webhooks come to `/api/hooks/phone?k=<secret per install>`; set `ORIGIN` to the site's public address so the right URL is registered.

| | Calls in app | Texts | Call logging and recordings | Webhooks |
|---|---|---|---|---|
| Aircall | Aircall Workspace (embedded) | Yes, agent conversations (shown in the Aircall app) | Yes | Registered automatically; each delivery's token is checked. API access needs the Professional plan |
| JustCall | JustCall dialer (embedded) | Yes | Yes | Paste the URL shown after adding it into JustCall > APIs and Webhooks, ticking call.completed, sms.received and sms.sent. Needs the Team plan |
| Dialpad | Mini dialer (embedded) | Yes | Yes | Registered automatically, signed with a per-install secret (JWT). A company admin makes the key; give it `message_content_export` and `recordings_export` |
| Zoom Phone | Opens the Zoom app | No | No | None |

Only one phone system is on at a time. Check with your provider that two-way texting works on your country's numbers.

## Stripe

Each account adds its own under Integrations with a secret key or (safer) a restricted key with write access to Customers, Invoices, Payment Links, Prices, Products and Webhook Endpoints, and read access to Checkout Sessions and Charges. Connecting registers a webhook on that Stripe account (`/api/hooks/stripe?k=…`, signed with its own secret). Payments made through links created in Stripe itself are matched to a lead by email or phone.

## Instagram DMs

One Meta app serves the whole site; each person connects their own Instagram business or creator account from the Inbox (no Facebook Page needed). New Meta apps use **API setup with Unified login**:

1. At developers.facebook.com, create a **Business** app with the use case "Manage messaging & content on Instagram".
2. App settings > Basic: App domains `chiaro-studios.com`, privacy URL `/privacy`, terms `/terms`, data deletion URL `/delete-account`, a category and an icon.
3. Instagram > API setup with Unified login: **Create new configuration** (the default one is fine) and copy its **configuration ID**. Register the redirect URL `https://<your site>/api/instagram/callback`.
4. In the server's env file (`/etc/closer-desk.env`): `META_APP_ID` and `META_APP_SECRET` (App settings > Basic), `IG_CONFIG_ID` (the configuration ID), and `IG_WEBHOOK_TOKEN` (any random string). Restart.
5. Configure webhooks on the same tab: callback `https://<your site>/api/instagram/webhook`, the same verify token, then subscribe to `messages` (and `comments`, for comment-to-DM automations).
6. App roles: add your Instagram account as a tester and accept the invite in Instagram. Switch the app to Live.
7. Open Inbox, Connect Instagram, and pick your Instagram account (and an ad account, for Reporting > Ads).

**One account per offer:** connect a second Instagram account while that offer is open (Inbox > Add an account for another offer) and it goes on that offer. The Inbox, Instagram automations and Reporting > Ads then follow the offer you have open. "Every other offer" is the account used by offers without their own; the first account starts there.

Older apps that still have **API setup with Instagram login** can use `IG_APP_ID` and `IG_APP_SECRET` from that page instead of `IG_CONFIG_ID`. Instagram only allows replies within 24 hours of the person's last message. Other people's accounts need App Review (Advanced Access) and business verification.

## Sign-in

The homepage, Docs, terms and privacy pages, and share links are public. Everything else needs a
sign-in. The first account is made on first open, and becomes the admin. After that, people sign up
with an email and a 6-digit code, or with Google, depending on the sign-up mode. Team and account
invite links let people in even when sign-up is invite only. Settings > Account lists every signed-in
device, signs one out, and changes the password (which signs the others out). `/mcp` uses its own
Bearer keys.

## Android app

`android/` is a native app (Kotlin, Jetpack Compose) for the same account:

- **Dashboard across every offer**, each offer's leads with search, and the full Closer Desk pages
  inside the app for everything else.
- **Caller matching, like a CRM dialler.** When a lead rings, or you ring one, a card floats over the
  call with the offer, status, reason, follow-up, last contact and note. Numbers are matched on the
  phone (last 9 digits, the same rule as the server) against a copy of every lead, so it shows before
  the network wakes up. Booked calls with a phone number match too.
- **After the call**, a notification opens the outcome pad (reason required, callback and booking
  times), which logs exactly like the lead page does.

Setup on the phone (Call matching screen): make it the Caller ID app, allow phone and call log, allow
"Display over other apps", and notifications. Android blocks call log and overlay access for apps
installed outside the Play Store until you choose **Allow restricted settings** in the app's App info.

Two builds come from the same code:
- **full**: everything above, including reading the call log so calls you dial anywhere are matched.
  Signed releases go to GitHub for Obtainium.
- **play**: for Google Play, which restricts call log access to dialler apps. Incoming calls are matched
  through the caller ID role, and calls you start from Closer Desk through the number you tapped.

Both get notifications through Firebase Cloud Messaging once the server has the `FIREBASE_*` settings.
Accounts can be deleted in the app or on the web (Settings > Account), and `/delete-account` explains
how, for Play's account deletion requirement.

Builds: `.github/workflows/android.yml` builds on every change under `android/` and publishes a GitHub
Release with the full APK (for Obtainium) and the play app bundle (`.aab`, to upload to Google Play).
Local compile: `cd android && gradle :app:assembleFullDebug :app:assemblePlayDebug`.

## For AI assistants (MCP)

Closer Desk serves an [MCP](https://modelcontextprotocol.io) endpoint at `/mcp` (Streamable HTTP), so an assistant can read and update the CRM. Connect with the header `Authorization: Bearer <key>`, using either:

- **a personal access key** made in Settings. It works on that person's account only, and is read only unless they made it read and write. What it changes shows as "by <key name>".
- **the server's `CLOSER_MCP_TOKEN`**, which works on the first account.
 The tools are part of the app, so they change with the code on every deploy, and the server reports the commit it was built from.

| Tool | What it does |
| --- | --- |
| `crm_overview` | Offers, lead counts per list, rules |
| `search_leads` | Find leads by list, text, channel or missing field |
| `get_lead` | One lead with notes, research columns, booked call and history |
| `search_calls` | Sales calls between two dates: who, when, the outcome and why, the package and cash |
| `get_call` | One call in full, with transcripts, timestamped notes and reviews |
| `update_lead`, `update_leads` | Change fields on one or many leads (bulk fills only fill blanks by default) |
| `add_lead`, `import_leads` | Add leads, with duplicate checks |
| `log_contact`, `log_contacts` | Add calls, SMS or emails to leads' histories (batches skip ones already logged) |
| `check_consent`, `set_consent` | Check a lead hasn't asked you to stop, and record when they do |
| `dialling_stats` | A month's Dialling numbers |
| `recent_changes` | What was changed through the endpoint |

Only calls you made can count on the Dialling numbers, and only when the assistant is told to count them. There is no delete tool. Every write is recorded in the `api_log` table.

All names, phone numbers and figures in the screenshots are made up. The screenshots are from an earlier version, so some screens have changed since.
