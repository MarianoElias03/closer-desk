<script>
  // One task (or a callback shown as a task). Tap anywhere on it to open the lead or call; the tick
  // marks it done and the clock moves it to another day or time.
  import { slide } from 'svelte/transition';
  import Icon from './Icon.svelte';
  import { markDone, rescheduleTask, remindLabel, hrefOf } from '$lib/tasks.svelte.js';

  let { task: t, tz, today, showLead = true, ondeleted = null } = $props();
  let moving = $state(false);
  let date = $state('');
  let time = $state('');
  const href = $derived(showLead ? hrefOf(t) : null);

  function open(e) {
    if (!href || moving || e.target.closest('button, a, input, form')) return;
    // another offer's lead switches offer, so load the page fresh
    location.href = href;
  }
  function startMove(e) {
    e.stopPropagation();
    date = t.date > today ? t.date : today;
    time = t.time || '';
    moving = !moving;
  }
  async function save(e) {
    e.preventDefault();
    if (await rescheduleTask(t, date, time)) moving = false;
  }
  const quick = (n) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const sub = $derived.by(() => {
    const when = t.due ? (t.callback && t.date < today ? `was due ${t.date.slice(8)}/${t.date.slice(5, 7)}` : t.callback ? (t.time ? `today, ${t.time}` : 'today') : 'Due now') : remindLabel(t, tz);
    return [t.callback ? `Callback${t.note ? `, ${t.note}` : ''}` : showLead && t.lead ? t.lead : '', !t.callback && t.note && !showLead ? t.note : '', when].filter(Boolean).join(' · ');
  });
</script>

<li class:due={t.due} class:link={!!href}>
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div class="row" onclick={open} title={href ? 'Open' : undefined}>
    <button class="tick" onclick={(e) => (e.stopPropagation(), markDone(t))} aria-label="Mark {t.title} done" title="Done"><Icon name="check" size={12} /></button>
    <span class="tx">
      {#if href}<a class="ttl" {href} data-sveltekit-reload>{t.title}</a>{:else}<b class="ttl">{t.title}</b>{/if}
      <span class="small sub" class:duetxt={t.due}>{sub}</span>
    </span>
    <button class="btn small ghost mv" onclick={startMove} aria-expanded={moving} title="Reschedule"><Icon name="clock" size={14} /><span class="mvl">Reschedule</span></button>
    {#if ondeleted}<button class="btn small ghost" onclick={(e) => (e.stopPropagation(), ondeleted(t))} aria-label="Delete {t.title}" title="Delete"><Icon name="trash" size={14} /></button>{/if}
  </div>
  {#if moving}
    <form class="move" onsubmit={save} transition:slide={{ duration: 150 }}>
      <button type="button" class="btn small" class:primary={date === quick(1)} onclick={() => (date = quick(1))}>Tomorrow</button>
      <button type="button" class="btn small" class:primary={date === quick(7)} onclick={() => (date = quick(7))}>Next week</button>
      <input type="date" bind:value={date} min={today} aria-label="New day" required />
      <input type="time" bind:value={time} aria-label="Time (optional)" title={t.callback ? 'Optional. With a time the callback goes on your calendar' : 'Optional'} />
      <button class="btn small primary">Move</button>
      <button type="button" class="btn small ghost" onclick={() => (moving = false)}>Cancel</button>
    </form>
  {/if}
</li>

<style>
  li {
    border-radius: 10px;
    border: 1px solid var(--line-2);
    background: var(--raised);
    overflow: hidden;
  }
  li.due {
    border-color: color-mix(in srgb, var(--yellow) 60%, transparent);
    background: var(--yellow-soft);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 6px 8px 10px;
  }
  li.link .row {
    cursor: pointer;
  }
  li.link .row:hover {
    background: color-mix(in srgb, var(--ink) 4%, transparent);
  }
  .tick {
    flex: none;
    width: 22px;
    height: 22px;
    border-radius: 6px;
    border: 2px solid var(--line);
    background: var(--raised);
    padding: 0;
    display: grid;
    place-items: center;
    color: transparent;
    cursor: pointer;
  }
  .tick:hover {
    border-color: var(--green);
    color: var(--green);
  }
  .tx {
    flex: 1;
    display: grid;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .ttl {
    font-weight: 700;
    color: var(--ink);
    text-decoration: none;
  }
  .sub {
    color: var(--ink-3);
  }
  .duetxt {
    color: var(--yellow-ink);
  }
  .mv {
    flex: none;
  }
  .move {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    padding: 0 10px 10px 42px;
  }
  .move input {
    font: inherit;
    font-size: 13px;
    color: var(--ink);
    background: var(--raised);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 4px 6px;
  }
  @media (max-width: 620px) {
    .mvl {
      display: none;
    }
    .move {
      padding-left: 10px;
    }
  }
</style>
