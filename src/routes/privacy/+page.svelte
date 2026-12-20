<script>
  import LegalPage from '$lib/components/LegalPage.svelte';
  let { data } = $props();
</script>

<LegalPage title="Privacy policy" updated={data.updated}>
  <p>This explains what Closer Desk (run by {data.operator}) keeps about you and the people you add, why, and what you can do about it. We handle personal information in line with the Australian Privacy Principles.</p>

  <h2>What we keep</h2>
  <ul>
    <li><strong>Your account:</strong> your name, email, a scrambled form of your password (we can't read it), and the devices you're signed in on.</li>
    <li><strong>What you add:</strong> offers, leads and their contact details, calls, outcomes, notes, call recordings and their transcripts, and pre-call form answers.</li>
    <li><strong>From services you connect:</strong> calendar events, recordings and summaries, emails with your leads, form answers, Instagram direct messages (and the senders' usernames) to and from your Instagram account, calls (number, length, recording) and texts to and from the phone system you add (such as Aircall, JustCall or Dialpad), Meta ad performance for the ad account you share, and payment links, invoices and payments from your Stripe account, only from the accounts you connect yourself.</li>
    <li><strong>Technical:</strong> the IP address of sign-up, sign-in and reset requests (to stop abuse), and error logs.</li>
  </ul>

  <h2>Why</h2>
  <p>To run Closer Desk for you: show your numbers, keep your leads and calls in one place, send the emails you set up, and keep your account secure. We don't sell personal information and we don't use your leads' details for our own marketing.</p>

  <h2>Who else handles it</h2>
  <ul>
    <li>Our server host, where the database and recordings are stored.</li>
    <li>Our email provider, for sign-up codes and password resets.</li>
    <li>A speech-to-text service, when a recording is transcribed (the audio is sent to it for that).</li>
    <li>Cloudflare, for the check that stops bots signing up.</li>
    <li>Services you connect yourself (such as Google, Meta for Instagram and ads, Stripe, Aircall, JustCall, Dialpad, Fathom, Tally or Zoom), under their own privacy policies.</li>
  </ul>
  <p>Some of these may store or process information outside Australia.</p>

  <h2>Who can see it</h2>
  <p>Your data is private to your account. The site's admins can see account details and totals to run and support the service, and can view an account to fix a problem. That access is logged.</p>

  <h2>How long, and deleting it</h2>
  <p>We keep your data while you have an account. Remove anything you've added at any time, or ask us to delete your account and everything in it{data.contact ? ` by emailing ${data.contact}` : ''}. Backups are overwritten within a few weeks. You can also <a href="/delete-account">delete your whole account</a> yourself.</p>
  <p>Disconnecting Instagram (on the Inbox page) deletes your Instagram access and every Instagram message Closer Desk kept, straight away. Removing a phone system (on the Integrations page) deletes its keys and the calls and texts kept from it; entries already added to your leads' history stay until you remove them.</p>
  <p>When you delete an offer, we keep only its anonymous totals for our own statistics: cash collected, closes, calls, dials, bookings, how many leads it had, its package prices, its industry and dates. Nothing that identifies you, the offer or your leads (no names, contact details, notes or recordings) is kept.</p>

  <h2>Your rights</h2>
  <p>You can ask for a copy of the personal information we hold about you, or to correct it. If you're unhappy with how we've handled it, contact us first; you can also complain to the Office of the Australian Information Commissioner (oaic.gov.au).</p>

  <h2>Contact</h2>
  <p>{data.contact ? `Privacy questions: ${data.contact}.` : 'Privacy questions: contact the person who runs this site.'}</p>
</LegalPage>
