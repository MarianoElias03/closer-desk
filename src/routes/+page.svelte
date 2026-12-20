<script>
  // The homepage: what Closer Desk is and does, for people who come across the site. Signed-out
  // visitors to / land here; signed-in people go straight to their dashboard (+page.server.js).
  import { page } from '$app/state';
  import Icon from '$lib/components/Icon.svelte';
  import SiteHeader from '$lib/components/SiteHeader.svelte';

  const signedIn = $derived(!!page.data.user);
  const start = $derived(signedIn ? '/dashboard' : '/login?start=signup');

  const FEATURES = [
    { icon: 'phone', tone: 'blue', title: 'Leads and dialling', text: 'Import a list, dial down it and log each call with one tap. Callbacks land on your calendar and the queue puts the right lead in front of you next.' },
    { icon: 'calendar', tone: 'green', title: 'Your calendar, synced', text: 'Booked calls come straight in from Google Calendar, and everyone who books becomes a lead with their whole history in one place.' },
    { icon: 'record', tone: 'red', title: 'Recordings and transcripts', text: 'Drop in a call recording and get a transcript that follows along as it plays, with who said what. Click any line to jump there.' },
    { icon: 'layers', tone: 'yellow', title: 'Reviews against your flow', text: 'Every call scored phase by phase against your own closer flow, from the open to the close, with what went well and what to fix.' },
    { icon: 'link', tone: 'blue', title: 'Share and get feedback', text: 'Share one recording with a link. Your coach or team leaves notes at the exact moment and reviews the call, no account needed.' },
    { icon: 'dollar', tone: 'green', title: 'Closes, packages and cash', text: 'Log the outcome, the package they bought and the cash collected. Your closing numbers update on their own.' },
    { icon: 'mail', tone: 'red', title: 'Automatic emails', text: 'A thank-you after booking, a reminder before the call, a follow-up after the outcome, all sent from your own Gmail.' },
    { icon: 'bolt', tone: 'yellow', title: 'Bring your own AI', text: 'Connect Claude or another AI with your own key to look up calls, transcripts and leads, and download all your data any time.' }
  ];
  const STEPS = [
    ['Connect your calendar', 'Sign in with Google and your booked calls and their people come in by themselves.'],
    ['Take the call', 'Log the outcome, the package and the cash, and drop in the recording when you hang up.'],
    ['Review and get better', 'Read the transcript, score it against your flow, and share it for feedback.']
  ];
</script>

<svelte:head>
  <title>Closer Desk · The sales desk for closers</title>
  <meta name="description" content="Closer Desk keeps your leads, booked calls, recordings, transcripts, call reviews and closing numbers in one place." />
</svelte:head>

<SiteHeader />

<main class="home">
  <section class="hero">
    <div class="copy">
      <span class="eyebrow">For closers and appointment setters</span>
      <h1>The sales desk<br />built for closers.</h1>
      <p class="lede">Your leads, booked calls, recordings, call reviews and closing numbers, in one place. Spend less time in spreadsheets and more time on the phone.</p>
      <div class="ctas">
        <a class="btn primary big" href={start}>{signedIn ? 'Go to your dashboard' : 'Start for free'}</a>
        <a class="btn big" href="#features">See what it does</a>
      </div>
    </div>

    <!-- a picture of a call page, drawn in the page itself -->
    <div class="mock" aria-hidden="true">
      <div class="mtop">
        <span class="dot t-green"></span><b>Closing call</b><span class="chip t-green">Closed</span>
      </div>
      <div class="player">
        <span class="play">▶</span>
        <span class="bar"><span class="fill"></span><i style="left:22%" class="n1"></i><i style="left:47%" class="n2"></i><i style="left:71%" class="n1"></i></span>
        <span class="t">12:40</span>
      </div>
      <div class="lines">
        <p class="now"><span class="ts">12:31</span><span class="sp a">A</span>So what's held you back from sorting this out before now?</p>
        <p><span class="ts">12:38</span><span class="sp b">B</span>Honestly, I didn't know where to start, and it kept getting pushed.</p>
        <p><span class="ts">12:46</span><span class="sp a">A</span>That makes sense. If nothing changed, where would you be in a year?</p>
      </div>
      <div class="review">
        {#each [['Open', 8], ['Pain', 7], ['Future pacing', 6], ['Close', 9]] as [l, s]}
          <div class="rv"><span>{l}</span><span class="rb"><span style="width:{s * 10}%" class:green={s >= 7} class:yellow={s < 7}></span></span><b>{s}</b></div>
        {/each}
      </div>
      <div class="note"><span class="ts">12:38</span> Coach: great pause here, let them fill the silence.</div>
    </div>
  </section>

  <section class="strip" aria-label="At a glance">
    {#each [['Calls', 'synced from your calendar'], ['Transcripts', 'that follow along'], ['Reviews', 'against your flow'], ['Numbers', 'that update themselves']] as [a, b]}
      <div><strong>{a}</strong><span>{b}</span></div>
    {/each}
  </section>

  <section class="features" id="features">
    <h2>Everything a closer needs, nothing they don't</h2>
    <p class="sub">Built around the way sales calls actually happen: book it, take it, log it, learn from it.</p>
    <div class="grid">
      {#each FEATURES as f}
        <article class="card">
          <span class="ic t-{f.tone}"><Icon name={f.icon} size={20} /></span>
          <h3>{f.title}</h3>
          <p>{f.text}</p>
        </article>
      {/each}
    </div>
  </section>

  <section class="how">
    <h2>How it works</h2>
    <ol>
      {#each STEPS as [t, d], i}
        <li><span class="num">{i + 1}</span><div><h3>{t}</h3><p>{d}</p></div></li>
      {/each}
    </ol>
  </section>

  <section class="dev">
    <div>
      <span class="eyebrow">For power users</span>
      <h2>Your data, your AI</h2>
      <p>Make a personal key and connect Claude, Cursor or your own scripts to your Closer Desk. Look up calls, transcripts and leads, or let your assistant log contacts for you. Every key sees only your own account, and you can download everything any time.</p>
      <a class="btn" href="/docs"><Icon name="list" size={15} />Read the docs</a>
    </div>
    <pre aria-label="Example"><code><span class="c"># Connect Claude Code to your Closer Desk</span>
claude mcp add --transport http closer-desk \
  {page.url.origin}/mcp \
  --header "Authorization: Bearer cd_your_key"</code></pre>
  </section>

  <section class="cta">
    <h2>Ready to run a tighter desk?</h2>
    <p>Set up in a few minutes. Bring your calendar, keep your numbers.</p>
    <a class="btn primary big" href={start}>{signedIn ? 'Go to your dashboard' : 'Create your account'}</a>
  </section>
</main>

<footer class="foot">
  <div class="in">
    <span>© {new Date().getFullYear()} Closer Desk</span>
    <nav aria-label="Footer"><a href="/docs">Docs</a><a href="/changelog">Changelog</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a>{#if !signedIn}<a href="/login">Sign in</a>{/if}</nav>
  </div>
</footer>

<style>
  .home {
    max-width: 1120px;
    margin: 0 auto;
    padding: 0 20px;
  }
  .eyebrow {
    display: inline-block;
    font-size: 12.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--blue);
  }
  h1 {
    margin: 10px 0 16px;
    font-size: clamp(38px, 6vw, 64px);
    line-height: 1.02;
    letter-spacing: -0.02em;
  }
  h2 {
    margin: 0 0 8px;
    font-size: clamp(26px, 3.4vw, 36px);
    letter-spacing: -0.01em;
  }
  h3 {
    margin: 0 0 6px;
    font-size: 17px;
  }
  .btn.big {
    height: 46px;
    padding: 0 20px;
    font-size: 15.5px;
    border-radius: 12px;
  }
  a.btn {
    text-decoration: none;
  }
  /* ---- hero ---- */
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
    gap: 40px;
    align-items: center;
    padding: 64px 0 40px;
  }
  .lede {
    font-size: 18px;
    line-height: 1.55;
    color: var(--ink-2);
    max-width: 520px;
    margin: 0 0 24px;
  }
  .ctas {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
  .mock {
    display: grid;
    gap: 12px;
    padding: 18px;
    border-radius: 18px;
    background: var(--raised, #fff);
    border: 1px solid var(--line);
    box-shadow: 0 24px 60px rgb(15 19 48 / 0.12);
    transform: rotate(0.6deg);
  }
  .mtop {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
  }
  .mtop .chip {
    margin-left: auto;
    font-size: 12px;
    font-weight: 700;
    padding: 3px 10px;
    border-radius: 99px;
    background: var(--tone-soft);
    color: var(--tone);
  }
  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--tone);
  }
  .player {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid var(--line);
  }
  .play {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--ink);
    color: var(--chalk);
    font-size: 12px;
  }
  .bar {
    position: relative;
    flex: 1;
    height: 6px;
    border-radius: 3px;
    background: var(--line);
  }
  .fill {
    position: absolute;
    inset: 0 58% 0 0;
    border-radius: 3px;
    background: var(--blue);
  }
  .bar i {
    position: absolute;
    top: -9px;
    width: 9px;
    height: 9px;
    margin-left: -4.5px;
    border-radius: 50%;
    border: 2px solid #fff;
  }
  .n1 {
    background: hsl(205 80% 48%);
  }
  .n2 {
    background: hsl(18 80% 48%);
  }
  .t {
    font-size: 12px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }
  .lines {
    display: grid;
    gap: 4px;
  }
  .lines p {
    display: flex;
    gap: 8px;
    margin: 0;
    padding: 6px 8px;
    border-radius: 8px;
    font-size: 13.5px;
    color: var(--ink-2);
  }
  .lines p.now {
    background: color-mix(in srgb, var(--blue) 13%, transparent);
    color: var(--ink);
    font-weight: 600;
  }
  .ts {
    flex: none;
    color: var(--blue);
    font-size: 12px;
    font-weight: 700;
    padding-top: 1px;
  }
  .sp {
    flex: none;
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: 5px;
    color: #fff;
    font-size: 10.5px;
    font-weight: 800;
  }
  .sp.a {
    background: #2563eb;
  }
  .sp.b {
    background: #c2410c;
  }
  .review {
    display: grid;
    gap: 6px;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--iron-soft);
  }
  .rv {
    display: grid;
    grid-template-columns: 96px 1fr 18px;
    gap: 10px;
    align-items: center;
    font-size: 12.5px;
    font-weight: 600;
  }
  .rb {
    height: 6px;
    border-radius: 3px;
    background: var(--line);
    overflow: hidden;
  }
  .rb span {
    display: block;
    height: 100%;
    border-radius: 3px;
  }
  .rb .green {
    background: var(--green, #16a34a);
  }
  .rb .yellow {
    background: var(--yellow, #eab308);
  }
  .note {
    padding: 8px 10px;
    border-radius: 10px;
    background: hsl(205 90% 92%);
    color: #111;
    font-size: 13px;
  }
  /* ---- at a glance ---- */
  .strip {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    padding: 18px 0 8px;
  }
  .strip div {
    display: grid;
    gap: 2px;
    padding: 14px 16px;
    border-left: 3px solid var(--blue);
  }
  .strip div:nth-child(2) {
    border-color: var(--red);
  }
  .strip div:nth-child(3) {
    border-color: var(--yellow, #eab308);
  }
  .strip div:nth-child(4) {
    border-color: var(--green, #16a34a);
  }
  .strip strong {
    font-size: 18px;
  }
  .strip span {
    color: var(--ink-2);
    font-size: 14px;
  }
  /* ---- features ---- */
  .features {
    padding: 64px 0 24px;
  }
  .sub {
    margin: 0 0 24px;
    color: var(--ink-2);
    font-size: 16.5px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 14px;
  }
  .card {
    padding: 20px;
    border-radius: 16px;
    background: var(--raised, #fff);
    border: 1px solid var(--line);
  }
  .card p {
    margin: 0;
    color: var(--ink-2);
    font-size: 14.5px;
    line-height: 1.55;
  }
  .ic {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    margin-bottom: 14px;
    border-radius: 12px;
    background: var(--tone-soft);
    color: var(--tone);
  }
  /* ---- how it works ---- */
  .how {
    padding: 48px 0 24px;
  }
  .how ol {
    list-style: none;
    margin: 20px 0 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
  }
  .how li {
    display: flex;
    gap: 14px;
    padding: 20px;
    border-radius: 16px;
    border: 1px dashed var(--line);
  }
  .how p {
    margin: 0;
    color: var(--ink-2);
    font-size: 14.5px;
    line-height: 1.5;
  }
  .num {
    flex: none;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--ink);
    color: var(--chalk);
    font-weight: 800;
  }
  /* ---- developers ---- */
  .dev {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 32px;
    align-items: center;
    margin: 48px 0 0;
    padding: 32px;
    border-radius: 20px;
    background: #0f1330;
    color: #e9ecff;
  }
  .dev .eyebrow {
    color: #9aa6ff;
  }
  .dev h2 {
    color: #fff;
  }
  .dev p {
    color: #c3c8ee;
    line-height: 1.6;
    margin: 0 0 18px;
  }
  .dev pre {
    margin: 0;
    padding: 18px;
    border-radius: 14px;
    background: #070a1f;
    color: #e9ecff;
    font-size: 13px;
    line-height: 1.6;
    overflow-x: auto;
  }
  .dev .btn {
    background: #fff;
    border-color: #fff;
    color: #0f1330;
  }
  .dev .btn:hover {
    background: #e9ecff;
  }
  .dev .c {
    color: #7f88c4;
  }
  /* ---- call to action and footer ---- */
  .cta {
    text-align: center;
    padding: 72px 0;
  }
  .cta p {
    margin: 0 0 22px;
    color: var(--ink-2);
    font-size: 16.5px;
  }
  .foot {
    border-top: 1px solid var(--line);
  }
  .foot .in {
    max-width: 1120px;
    margin: 0 auto;
    padding: 20px;
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    justify-content: space-between;
    color: var(--ink-3);
    font-size: 13.5px;
  }
  .foot nav {
    display: flex;
    gap: 16px;
  }
  .foot a {
    color: var(--ink-2);
    text-decoration: none;
  }
  .foot a:hover {
    color: var(--ink);
  }
  @media (max-width: 900px) {
    .hero,
    .dev {
      grid-template-columns: minmax(0, 1fr);
    }
    .hero {
      padding-top: 40px;
    }
    .mock {
      transform: none;
    }
    .how ol,
    .strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @media (max-width: 560px) {
    .how ol {
      grid-template-columns: minmax(0, 1fr);
    }
    .dev {
      padding: 22px;
    }
  }
</style>
