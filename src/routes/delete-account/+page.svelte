<script>
  import LegalPage from '$lib/components/LegalPage.svelte';
  let { data } = $props();
</script>

<LegalPage title="Delete your account" updated={data.updated}>
  <p>You can delete your Closer Desk account, and everything in it, yourself at any time, from the website or the Android app.</p>

  <h2>How</h2>
  <ol>
    <li>Sign in to Closer Desk.</li>
    <li>Open <strong>Settings</strong> and find <strong>Account</strong>.</li>
    <li>Press <strong>Delete my account</strong>, type your username to confirm, and press <strong>Delete my account</strong> again.</li>
  </ol>
  <p><a href="/settings#delete">Go to Settings</a> (you'll be asked to sign in first).</p>
  {#if data.contact}<p>Can't sign in? Email <a href="mailto:{data.contact}">{data.contact}</a> from the address on your account and we'll delete it for you.</p>{/if}

  <h2>What's deleted</h2>
  <p>Straight away and for good: your account, profile and photo, every offer with its leads, calls, call recordings, transcripts, notes and reviews, your pre-call forms and their answers, your posts, comments and likes in teams, your notes on other people's calls, the accounts you connected (Google, Zoom, Fathom), your access keys, and the phones and browsers signed in to it. Teams you own pass to the next person in them; a team with only you in it is deleted.</p>

  <h2>What's kept</h2>
  <p>Only anonymous totals from your offers, for our own statistics: cash collected, closes, calls, dials, bookings, how many leads, package prices, industry and dates. Nothing that identifies you, your offers or your leads. Backups are overwritten within a few weeks.</p>
</LegalPage>
