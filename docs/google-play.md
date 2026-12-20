# Putting Closer Desk on Google Play

Everything Play asks for, in the order it asks. The app bundle (`closer-desk-play-vX.aab`) is built by
GitHub Actions on every change to `android/` and attached to the release on the Releases page. The
graphics are in `docs/play/`.

## 1. Developer account

1. Sign up at **play.google.com/console** ($25 once, plus identity verification).
2. Pick the account type:
   - **Organisation** (recommended if Chiaro Studios is a registered business). You need a **D-U-N-S number**, which is free from Dun & Bradstreet and takes a few days. Organisation accounts can publish to everyone as soon as the app passes review.
   - **Personal**: quicker to open. But new personal accounts must first run a **closed test with at least 12 testers, opted in for 14 days in a row**, before Play unlocks production.

## 2. Create the app

Play Console > **Create app**.

| Field | Value |
|---|---|
| App name | Closer Desk |
| Default language | English (Australia), en-AU |
| App or game | App |
| Free or paid | Free |

## 3. Main store listing

**Short description** (80 characters max):

> Leads, calls, DMs and cash in one place: the sales desk for closers.

**Full description:**

> Closer Desk is the sales desk built for closers and appointment setters. Your leads, booked calls, recordings, call reviews and numbers, in one place, on your phone and your computer.
>
> • See who's calling: matching leads pop up over the call, and a "how did that go?" prompt logs the outcome when you hang up.
> • Dial down your list with one tap and log every outcome with its reason.
> • Booked calls, callbacks and your calendar, with the lead's history on every call.
> • Instagram DMs and texts in one Inbox, with automatic replies and follow-ups.
> • Reporting by day, week, month or year: dials, bookings, closes, cash, and what your ads turned into.
> • Teams with a leaderboard, call reviews and a shared timeline.
> • Send payment links and invoices, and watch the cash land on the close.
>
> Everything you do on your computer works in the app too. Sign in with your Closer Desk account from chiaro-studios.com.

**Graphics** (in `docs/play/`):

| Asset | File |
|---|---|
| App icon (512×512) | `icon-512.png` |
| Feature graphic (1024×500) | `feature-1024x500.png` |
| Phone screenshots (1080×2160) | the five `phone-*.png` files |

Play needs at least 2 phone screenshots and allows up to 8.

**Category:** Business. **Contact email:** your support email. **Website:** https://chiaro-studios.com

## 4. App content

Answer each section under Policy > **App content**.

- **Privacy policy:** https://chiaro-studios.com/privacy
- **App access:** "All or some functionality is restricted". Add a test login for the reviewers: make a demo account on chiaro-studios.com with a sample offer and leads, then give its username and password.
- **Ads:** No, the app has no ads.
- **Content rating:** fill in the questionnaire with category "Utility, productivity, communication". Answer no to violence, sexual content and gambling. Yes, users can communicate with each other (team posts and messages). No location sharing.
- **Target audience:** 18 and over.
- **News app:** No.
- **Government app:** No.
- **Financial features:** None. The app only sends payment links and invoices from the user's own Stripe account and doesn't process payments.
- **Health:** No.
- **Account deletion:** in-app (Settings > Account > Delete my account). Web URL: https://chiaro-studios.com/delete-account

**Data safety.** All data is encrypted in transit (HTTPS), and users can ask for deletion (Delete my account).

| Data | Collected | Shared | Why |
|---|---|---|---|
| Name, email address, user IDs | Yes | No | Account management, app functionality |
| Phone number (of the caller or the number dialled) | Yes | No | App functionality: matching calls to leads |
| Messages (Instagram DMs and texts, notes) | Yes | No | App functionality |
| Audio (call recordings the user uploads) | Yes | No | App functionality (transcripts) |
| Contacts (the user's own leads) | Yes | No | App functionality |
| App activity (outcomes logged) | Yes | No | App functionality, analytics shown to the user |
| Device or other IDs (notification token) | Yes | No | App functionality (notifications) |
| Crash logs / diagnostics | Yes | No | App functionality (error log) |
| Location, photos, financial info, health | No | | |

**Permissions.** The Play version doesn't read the call log. For "Display over other apps", explain that it shows the matching lead's card over the call screen while on a call with a lead. Call matching uses Android's caller ID role and the phone state.

## 5. Releases

1. **Testing > Internal testing > Create release.**
   - Accept **Play App Signing**: Google keeps the signing key and your keystore becomes the upload key.
   - Upload the newest `closer-desk-play-*.aab` from GitHub Releases. Release notes: "First release."
   - Add yourself as a tester, open the opt-in link on your phone and install the app from Play.
2. **Personal account:** promote it to **Closed testing**, add 12 or more testers by email, and have them opt in. After 14 days, apply for production.
3. **Production > Create release:** promote the tested build, pick the countries (Australia to start, or everywhere) and send it for review. First reviews usually take a few days.

**Updates later:** each push that changes `android/` builds a new `.aab` with a higher version number. Upload it as a new release on the same track.

## 6. Before you submit

- Notifications on the Play app need the Firebase settings on the server (`FIREBASE_SERVICE_ACCOUNT`, `FIREBASE_ANDROID_CONFIG`). Without them the app works, but no notifications arrive.
- The app targets Android 16 (API 36), which Play requires for new apps.
