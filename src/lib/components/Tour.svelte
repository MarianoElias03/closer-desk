<script>
  // The guided tour: highlights each part of the app in turn with a line on what it's for. Opens with
  // ?tour=1 (from the welcome page, or "Take the tour" in Settings). Esc or Skip ends it.
  import { page } from '$app/state';
  import { replaceState } from '$app/navigation';
  import { tick, untrack } from 'svelte';

  const STEPS = [
    { find: () => visible('.offer-m, .offer'), title: 'Your offer', text: "Everything you see belongs to the offer that's open. Switch offers or add new ones here." },
    { nav: 'Today', title: 'Today', text: "Tap the dial pad after every call, see today's booked calls, and how the month is going." },
    { nav: 'Leads', title: 'Leads', text: 'Import a list and dial down it. Every lead keeps its whole history: calls, notes, emails and recordings.' },
    { nav: 'Reporting', title: 'Reporting', text: 'Your dialling and closing numbers, where bookings came from, how your calls score, and feedback from others.' },
    { nav: 'Calendar', title: 'Calendar', text: 'Booked calls from your Google Calendar, coloured by outcome. Click one to log how it went.' },
    { nav: 'Teams', title: 'Teams', text: 'Leaderboards with other closers, a team timeline to post wins, team calls and organisations.' },
    { nav: 'Settings', title: 'Settings', text: 'Connect Google, Zoom and email, set up pre-call forms, and edit your profile. You can take this tour again from here.' }
  ];
  const visible = (sel) => [...document.querySelectorAll(sel)].find((el) => el.getBoundingClientRect().width > 0) || null;
  // a sidebar (or bottom bar) link by its label; on a phone "Reporting" is shown as "Reports"
  const navLink = (label) =>
    [...document.querySelectorAll('nav a')].find((a) => a.getBoundingClientRect().width > 0 && [label, label === 'Reporting' ? 'Reports' : label].some((l) => a.textContent.includes(l))) || null;

  let open = $state(false);
  let i = $state(0);
  let box = $state(null); // the highlighted element's rectangle
  const steps = $derived(STEPS.filter((s) => (s.nav ? navLink(s.nav) : s.find())));
  const step = $derived(steps[i]);

  // opens when ?tour=1 arrives (once per arrival: closing it doesn't bring it back)
  let shownFor = '';
  $effect(() => {
    const href = page.url.href;
    if (page.url.searchParams.get('tour') !== '1' || href === shownFor) return;
    shownFor = href;
    untrack(() => {
      i = 0;
      open = true;
    });
  });
  async function place() {
    await tick();
    const el = step && (step.nav ? navLink(step.nav) : step.find());
    if (!el) return (box = null);
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    box = { x: r.left - 6, y: r.top - 6, w: r.width + 12, h: r.height + 12 };
  }
  $effect(() => {
    if (open) {
      i;
      place();
    }
  });
  function end() {
    open = false;
    const u = new URL(page.url);
    if (u.searchParams.has('tour')) {
      u.searchParams.delete('tour');
      replaceState(u.pathname + u.search + u.hash, page.state);
    }
  }
  const next = () => (i < steps.length - 1 ? i++ : end());
  const keys = (e) => {
    if (!open) return;
    if (e.key === 'Escape') end();
    else if (e.key === 'ArrowRight') next();
    else if (e.key === 'ArrowLeft' && i) i--;
  };
  // the card sits beside the highlight on a wide screen, and above or below it on a phone
  const card = $derived.by(() => {
    if (!box) return 'left: 50%; top: 50%; transform: translate(-50%, -50%)';
    const W = typeof window === 'undefined' ? 1200 : window.innerWidth;
    const H = typeof window === 'undefined' ? 800 : window.innerHeight;
    if (W > 860 && box.x + box.w + 340 < W) return `left: ${box.x + box.w + 14}px; top: ${Math.max(12, Math.min(box.y, H - 220))}px`;
    return box.y > H / 2 ? `left: 12px; right: 12px; bottom: ${H - box.y + 12}px` : `left: 12px; right: 12px; top: ${box.y + box.h + 12}px`;
  });
</script>

<svelte:window onkeydown={keys} onresize={() => open && place()} />

{#if open && step}
  <div class="tour" role="dialog" aria-modal="true" aria-label="Tour of Closer Desk">
    {#if box}<div class="spot" style="left: {box.x}px; top: {box.y}px; width: {box.w}px; height: {box.h}px"></div>{:else}<div class="dim"></div>{/if}
    <div class="card" style={card}>
      <span class="count">{i + 1} of {steps.length}</span>
      <h2>{step.title}</h2>
      <p>{step.text}</p>
      <div class="acts">
        <button class="btn small ghost" onclick={end}>{i === steps.length - 1 ? 'Close' : 'Skip tour'}</button>
        <span class="grow"></span>
        {#if i}<button class="btn small" onclick={() => i--}>Back</button>{/if}
        <button class="btn small primary" onclick={next}>{i === steps.length - 1 ? 'Done' : 'Next'}</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .tour {
    position: fixed;
    inset: 0;
    z-index: 90;
  }
  .dim {
    position: fixed;
    inset: 0;
    background: rgb(10 15 30 / 0.55);
  }
  /* the highlight: a clear hole in a dark overlay */
  .spot {
    position: fixed;
    border-radius: 12px;
    box-shadow: 0 0 0 9999px rgb(10 15 30 / 0.55);
    outline: 2px solid var(--blue);
    transition: all 0.25s var(--ease-out);
    pointer-events: none;
  }
  .card {
    position: fixed;
    width: min(320px, calc(100vw - 24px));
    padding: 16px;
    border-radius: 14px;
    background: var(--raised);
    color: var(--ink);
    border: 1px solid var(--line);
    box-shadow: var(--shadow);
  }
  @media (max-width: 860px) {
    .card {
      width: auto;
    }
  }
  .count {
    font-size: 12px;
    font-weight: 700;
    color: var(--ink-3);
  }
  h2 {
    margin: 2px 0 6px;
    font-size: 18px;
  }
  p {
    margin: 0;
    color: var(--ink-2);
    line-height: 1.45;
    font-size: 14.5px;
  }
  .acts {
    display: flex;
    gap: 6px;
    align-items: center;
    margin-top: 14px;
  }
  .grow {
    flex: 1;
  }
</style>
