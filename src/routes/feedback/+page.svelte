<script>
  import { invalidateAll } from '$app/navigation';
  import Icon from '$lib/components/Icon.svelte';
  import { time, relative } from '$lib/fmt.js';
  import { toast } from '$lib/toast.svelte.js';

  let { data } = $props();
  const fresh = $derived(data.items.filter((c) => c.fresh));
  const older = $derived(data.items.filter((c) => !c.fresh));
  let busy = $state(false);

  async function ack(callId = null) {
    busy = true;
    try {
      const r = await fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(callId ? { callId } : {}) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not save that');
      await invalidateAll();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      busy = false;
    }
  }
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: data.tz }) : '');
  const what = (c) =>
    [c.notes && `${c.notes} note${c.notes === 1 ? '' : 's'}`, c.reviews && `${c.reviews} review${c.reviews === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
</script>

<svelte:head><title>Feedback · Closer Desk</title></svelte:head>

<header class="top">
  <div>
    <h1>Feedback</h1>
    <p class="muted">Calls a teammate or someone with a share link has reviewed or left notes on. Open one to read what they said.</p>
  </div>
  {#if fresh.length}<button class="btn primary" disabled={busy} onclick={() => ack()}><Icon name="check" size={15} />Acknowledge all</button>{/if}
</header>

{#snippet row(c)}
  <li class:new={c.fresh}>
    <a href="/calls/{encodeURIComponent(c.callId)}" class="go">
      <span class="who">{c.who.slice(0, 3).join(', ')}{c.who.length > 3 ? ` and ${c.who.length - 3} more` : ''}</span>
      <span class="what">{what(c)} on <b>{c.call.prospect || 'a call'}</b> · {day(c.call.start)} {c.call.start ? time(c.call.start, data.tz) : ''}</span>
      <span class="faint when">{relative(c.at)}</span>
    </a>
    {#if c.fresh}<span class="newn">{c.fresh} new</span><button class="btn small ghost" disabled={busy} onclick={() => ack(c.callId)}>Acknowledge</button>{/if}
  </li>
{/snippet}

<section class="panel">
  <div class="head"><h2>New</h2></div>
  {#if fresh.length}
    <ul class="fb">{#each fresh as c (c.callId)}{@render row(c)}{/each}</ul>
  {:else}
    <p class="faint">You're all caught up. When someone reviews one of your calls it shows up here.</p>
  {/if}
</section>

{#if older.length}
  <section class="panel">
    <div class="head"><h2>Earlier</h2><p class="faint">Acknowledged in the last 30 days.</p></div>
    <ul class="fb">{#each older as c (c.callId)}{@render row(c)}{/each}</ul>
  </section>
{/if}

<style>
  .top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: end;
    gap: 16px;
    margin-bottom: 22px;
  }
  .top p {
    margin: 8px 0 0;
    max-width: 62ch;
  }
  .panel {
    padding: 22px;
    margin-bottom: 18px;
  }
  .head {
    margin-bottom: 6px;
  }
  .head h2 {
    margin: 0;
  }
  .head p {
    margin: 4px 0 0;
  }
  .newn {
    flex: none;
    font-size: 12px;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: 999px;
    background: var(--blue-soft);
    color: var(--blue);
  }
  .fb {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .fb li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 0;
    border-top: 1px solid var(--line-2);
  }
  .fb li:first-child {
    border-top: 0;
  }
  .go {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 2px;
    color: inherit;
    text-decoration: none;
  }
  .go:hover .what b {
    text-decoration: underline;
  }
  .who {
    font-weight: 700;
  }
  .new .who::before {
    content: '';
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--red);
    margin-right: 6px;
    vertical-align: 1px;
  }
  .what {
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }
  .when {
    font-size: 12px;
  }
</style>
