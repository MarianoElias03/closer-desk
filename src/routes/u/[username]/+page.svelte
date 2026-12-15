<script>
  // Someone's profile: who they are, their public offers with each one's numbers and their career totals,
  // their offer history, and their posts in teams you share. On your own, private offers show too
  // (marked) and each offer can be made public or private here.
  import { invalidateAll } from '$app/navigation';
  import Avatar from '$lib/components/Avatar.svelte';
  import Icon from '$lib/components/Icon.svelte';
  import { money, pct, relative } from '$lib/fmt.js';
  import { toast } from '$lib/toast.svelte.js';

  let { data } = $props();
  const p = $derived(data.p);
  const u = $derived(p.user);
  const tz = $derived(data.tz);
  // your own profile: switch between what others see and everything
  let view = $state('public');
  const shown = $derived(p.self && view === 'public' ? p.offers.filter((o) => o.isPublic) : p.offers);
  const career = $derived(p.self && view === 'all' ? p.career.all : p.career.public || p.career.all);
  const history = $derived(p.self && view === 'public' ? p.history.filter((h) => p.offers.find((o) => o.id === h.offerId)?.isPublic) : p.history);
  const day = (iso) => (iso ? new Date(iso.length === 10 ? iso + 'T00:00:00Z' : iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: iso.length === 10 ? 'UTC' : tz }) : '');
  const ROLE = { dm: 'DM setting', sdr: 'Dialling', closing: 'Closing' };
  let busy = $state(false);

  async function setPublic(o, isPublic) {
    busy = true;
    try {
      const r = await fetch(`/api/offers/${o.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ isPublic }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not change it');
      toast(isPublic ? `${o.name} now shows on your profile` : `${o.name} is private now`);
      await invalidateAll();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>@{u.username} · Closer Desk</title></svelte:head>

<header class="hero panel">
  <Avatar profile={u.avatar} size={84} />
  <div class="who">
    {#if u.name}<h1>{u.name}</h1><p class="handle">@{u.username}</p>{:else}<h1>@{u.username}</h1>{/if}
    <p class="faint small">Joined {day(u.joined)}{#if p.sharedTeams.length} · In {p.sharedTeams.map((t) => t.name).join(', ')} with you{/if}</p>
    {#if u.bio}<p class="bio">{u.bio}</p>{:else if p.self}<p class="faint">No bio yet. <a href="/profile">Add one</a>.</p>{/if}
  </div>
  {#if p.self}<a class="btn small" href="/profile"><Icon name="edit" size={14} />Edit profile</a>{/if}
</header>

{#if p.self}
  <div class="seg" role="tablist" aria-label="Show">
    <button role="tab" aria-selected={view === 'public'} class:on={view === 'public'} onclick={() => (view = 'public')}>What others see</button>
    <button role="tab" aria-selected={view === 'all'} class:on={view === 'all'} onclick={() => (view = 'all')}>Everything</button>
  </div>
{/if}

<section class="panel">
  <h2>Career</h2>
  {#if career}
    <div class="stats">
      <div><b class="num">{money(career.cash)}</b><span>Cash collected</span></div>
      <div><b class="num">{career.closed}</b><span>Closes</span></div>
      <div><b class="num">{career.calls}</b><span>Sales calls</span></div>
      <div><b class="num">{pct(career.closeRate, 0)}</b><span>Close rate</span></div>
      <div><b class="num">{career.dials}</b><span>Dials</span></div>
      <div><b class="num">{career.booked}</b><span>Booked</span></div>
    </div>
    <p class="faint small">Across {career.offers} {p.self && view === 'all' ? '' : 'public '}offer{career.offers === 1 ? '' : 's'}.</p>
  {:else}
    <p class="faint">{p.self ? "None of your offers are public yet. Make one public below and its numbers show here for others." : `@${u.username} hasn't shared any offers yet.`}</p>
  {/if}
</section>

<section class="panel">
  <h2>Offers</h2>
  {#if shown.length}
    <ul class="offers">
      {#each shown as o (o.id)}
        <li>
          <div class="oh">
            <span class="on"><b>{o.name}</b>{#if o.archived}<span class="chip t-slate">Archived</span>{/if}{#if p.self}<span class="chip {o.isPublic ? 't-green' : 't-slate'}">{o.isPublic ? 'Public' : 'Private'}</span>{/if}</span>
            <span class="faint small">{[o.industry, o.roles.map((r) => ROLE[r]).join(' + ')].filter(Boolean).join(' · ')}</span>
          </div>
          <div class="ostats">
            <span><b class="num">{money(o.stats.cash)}</b> cash</span>
            <span><b class="num">{o.stats.closed}</b> closed</span>
            <span><b class="num">{o.stats.calls}</b> calls</span>
            {#if o.stats.calls}<span><b class="num">{pct(o.stats.closeRate, 0)}</b> close rate</span>{/if}
            {#if o.stats.dials}<span><b class="num">{o.stats.dials}</b> dials</span>{/if}
          </div>
          <p class="faint small">{o.stats.firstDay ? `Worked ${day(o.stats.firstDay)} to ${day(o.stats.lastDay)}` : `Started ${day(o.createdAt)}, nothing logged yet`}</p>
          {#if p.self}
            <button class="btn small ghost" disabled={busy} onclick={() => setPublic(o, !o.isPublic)}>{o.isPublic ? 'Make private' : 'Show on my profile'}</button>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="faint">{p.self ? 'Nothing public yet. Switch to Everything to see all your offers.' : 'No public offers.'}</p>
  {/if}
</section>

{#if history.length}
  <section class="panel">
    <h2>Offer history</h2>
    <ol class="hist">
      {#each history as h, i (h.kind + h.offerId + i)}
        <li><span class="dot" class:arch={h.kind === 'archived'}></span><span><b>{h.kind === 'started' ? 'Started' : 'Archived'}</b> {h.offer}</span><span class="faint small">{day(h.at)}</span></li>
      {/each}
    </ol>
  </section>
{/if}

<section class="panel">
  <h2>Posts</h2>
  {#if p.posts.length}
    <ul class="posts">
      {#each p.posts as post (post.id)}
        <li>
          <p class="text">{post.text}</p>
          <span class="faint small"><a href="/teams/{post.team_id}">{post.team}</a> · {relative(post.created_at)}{post.likes ? ` · ${post.likes} like${post.likes === 1 ? '' : 's'}` : ''}{post.comments ? ` · ${post.comments} comment${post.comments === 1 ? '' : 's'}` : ''}</span>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="faint">{p.self ? "You haven't posted in a team yet." : p.teammate ? 'No posts in your teams yet.' : 'You see their posts once you share a team.'}</p>
  {/if}
</section>

<style>
  .panel {
    padding: 20px;
    margin-bottom: 16px;
    max-width: 820px;
  }
  h2 {
    margin: 0 0 12px;
    font-size: 18px;
  }
  .hero {
    display: flex;
    gap: 18px;
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .who {
    flex: 1;
    min-width: 220px;
  }
  .who h1 {
    margin: 0;
    font-size: clamp(26px, 5vw, 36px);
    overflow-wrap: anywhere;
  }
  .handle {
    margin: 2px 0 0;
    color: var(--ink-2);
    font-weight: 600;
  }
  .who .small {
    margin: 6px 0 0;
  }
  .bio {
    margin: 10px 0 0;
    white-space: pre-wrap;
    line-height: 1.5;
  }
  .seg {
    display: inline-flex;
    gap: 4px;
    padding: 4px;
    margin-bottom: 14px;
    border-radius: 12px;
    background: var(--iron-soft);
  }
  .seg button {
    border: 0;
    background: none;
    padding: 7px 12px;
    border-radius: 9px;
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-2);
    cursor: pointer;
  }
  .seg button.on {
    background: var(--raised);
    color: var(--ink);
    box-shadow: var(--shadow);
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: 14px;
  }
  .stats div {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .stats b {
    font-size: min(28px, 7vw);
    white-space: nowrap;
  }
  .stats span {
    font-size: 13px;
    color: var(--ink-2);
    font-weight: 600;
  }
  .offers,
  .posts,
  .hist {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 12px;
  }
  .offers li {
    display: grid;
    gap: 6px;
    justify-items: start;
    padding: 14px;
    border: 1px solid var(--line-2);
    border-radius: 12px;
    background: var(--raised);
  }
  .oh {
    display: grid;
    gap: 2px;
  }
  .on {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    font-size: 16px;
  }
  .on .chip {
    font-size: 11.5px;
  }
  .ostats {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    font-size: 14px;
    color: var(--ink-2);
  }
  .ostats b {
    color: var(--ink);
  }
  .offers p {
    margin: 0;
  }
  .hist li {
    display: grid;
    grid-template-columns: 14px 1fr auto;
    gap: 10px;
    align-items: center;
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--green);
  }
  .dot.arch {
    background: var(--iron);
  }
  .posts li {
    display: grid;
    gap: 4px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--line-2);
  }
  .posts li:last-child {
    border-bottom: 0;
    padding-bottom: 0;
  }
  .text {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    line-height: 1.5;
  }
</style>
