# Connecting Google accounts, and getting the app verified

Closer Desk lets each closer connect a Google account. It sends their emails (pre-call info, automations), puts booked calls on that account's calendar, and checks it for clashes. This needs a Google OAuth client. While the app is unverified, people see a "Google hasn't verified this app" screen before they can connect.

## 1. Make the OAuth client (once)

In Google Cloud, use the same project as the Gmail service account, or a new one.

1. **APIs & Services → Library**: enable **Gmail API** and **Google Calendar API**.
2. **Google Auth Platform → Branding** (older consoles call it the **OAuth consent screen**):
   - **App name:** Closer Desk
   - **User support email:** your support address
   - **App logo:** 120×120 PNG
   - **App home page:** `https://<your domain>/`
   - **Privacy policy:** `https://<your domain>/privacy`
   - **Terms of service:** `https://<your domain>/terms`
   - **Authorised domains:** your domain, for example `chiaro-studios.com`
   - **Developer contact:** your email
3. **Audience:** choose **External**. Click **Publish app** so it's **In production**. While it's in "Testing", only listed test users can connect, and every connection expires after 7 days.
4. **Data access → Add or remove scopes**:
   - `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`
   - `https://www.googleapis.com/auth/gmail.send` (sensitive)
   - `https://www.googleapis.com/auth/calendar.events` (sensitive)
   - Don't add `gmail.readonly`. It's a *restricted* scope, and an app used by other people needs a paid CASA security assessment every year to keep it.
5. **Clients → Create client → Web application**:
   - **Authorised redirect URI:** `https://<your domain>/api/google/callback`
   - Copy the **Client ID** and **Client secret**.

## 2. Tell Closer Desk

Add these to the server's `.env`, then restart:

```
GOOGLE_CLIENT_ID=<client id>
GOOGLE_CLIENT_SECRET=<client secret>
GOOGLE_REDIRECT_URI=https://<your domain>/api/google/callback
GOOGLE_MAIL_SYNC=0
```

- When the redirect URI points at `/api/google/callback`, connecting takes one click: Google brings the person straight back to Settings.
- `GOOGLE_MAIL_SYNC=0` leaves out reading the inbox. Leave it unset on a private server where only you connect, so you keep email sync.
- Don't set `GOOGLE_REFRESH_TOKEN` on a public server. That's the server owner's personal calendar.

## Sign in with Google

The same client powers **Continue with Google** on the sign-in and sign-up pages. That only asks for `openid email profile`, which needs no review. While the app is unverified, people may still see Google's warning screen, because the client also lists the send and calendar scopes. The button only shows once the redirect URI ends in `/api/google/callback`.

- If someone signs in with Google and an account already has that confirmed email, the Google sign-in is linked to that account.
- Otherwise a new account is made, but only when sign-up is open or they came from an invite or team link.

## 3. Verification (when the domain and home page are final)

Google checks that the domain is yours and that the home page and privacy policy match the app. Do this once the app has its permanent domain and a public home page that explains Closer Desk and links to the privacy policy.

1. **Verify the domain** in [Google Search Console](https://search.google.com/search-console), signed in with an owner of the Cloud project.
2. In **Google Auth Platform → Verification centre**, click **Prepare for verification** and fill it in. The text below is ready to paste.
3. Record a **demo video**, unlisted on YouTube, showing:
   - signing in to Closer Desk
   - Settings → Email accounts → **Connect**, and the Google consent screen with the address bar visible (so the client ID shows)
   - sending a pre-call email from a lead
   - booking a call that lands on the connected calendar
4. Submit. Sensitive-scope reviews usually take a few days to a few weeks, and there's no fee or security assessment.

### Scope justifications (paste into the form)

**gmail.send**
> Closer Desk is a sales tracker for closers. When a user books a sales call with a lead, they send that lead a pre-call email (meeting link, what to prepare) from their own Gmail address, either by pressing Send on the lead or through an automation the user sets up, such as "email the lead 24 hours before the call". The app only sends messages the user wrote or set up. It never reads, changes or deletes mail.

**calendar.events**
> When a user books a sales call in Closer Desk, the app creates the event (with the lead as a guest and a meeting link) on the user's connected Google Calendar. It updates or removes that event when the booking moves or is cancelled, and reads the user's events for the chosen time to warn about clashes before booking. It only changes events the app created.

**userinfo.email / profile / openid**
> Used to show which Google account is connected and to send from that address.

### What Google may ask

- **"Why not a narrower scope?"** `gmail.send` is the narrowest Gmail scope that can send mail. `calendar.events` is narrower than full `calendar`.
- **"Where is the data stored?"** Refresh tokens are stored on the Closer Desk server to send mail and manage events on the user's behalf. No email content is stored.
