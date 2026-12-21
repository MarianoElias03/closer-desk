<script>
  import { fly } from 'svelte/transition';
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import Icon from './Icon.svelte';
  import LeadSummary from './LeadSummary.svelte';
  import LeadPad from './LeadPad.svelte';
  import { SDR_OUTCOMES } from '$lib/stats.js';
  import { dialQueue, isDue, leadName, calendarNote } from '$lib/leads.js';
  import { toast } from '$lib/toast.svelte.js';

  let { leads, today, tz, reasons = {}, currentId = $bindable(null) } = $props();

  let skipped = $state([]);
  let last = $state(null);
  let busy = $state(false);

  const queue = $derived(dialQueue(leads, today).filter((l) => !skipped.includes(l.id)));
  const allQueued = $derived(dialQueue(leads, today));
  const current = $derived((currentId != null && leads.find((l) => l.id === currentId)) || queue[0] || null);
  const due = $derived(allQueued.filter((l) => isDue(l, today)).length);

  // Power dial: once started, each lead you move on to rings by itself after a short countdown, through
  // your phone system's dialer (or this device's phone app when there's none). You log the outcome here.
  const WAITS = [3, 5, 10];
  let power = $state(false);
  let wait = $state(read('cd-power-wait', 5));
  let countdown = $state(0);
  let calledId = null;
  let timer = null;
  function read(k, d) {
    try {
      const n = Number(localStorage.getItem(k));
      return WAITS.includes(n) ? n : d;
    } catch {
      return d;
    }
  }
  function setWait(n) {
    wait = n;
    try {
      localStorage.setItem('cd-power-wait', String(n));
    } catch {}
  }
  const stopTimer = () => {
    clearInterval(timer);
    timer = null;
    countdown = 0;
  };
  const hasNumber = (l) => /\d/.test(String(l?.phone || ''));
  function ring() {
    stopTimer();
    if (!current) return;
    calledId = current.id;
    if (!hasNumber(current)) {
      toast(`${leadName(current)} has no number, skipped`);
      skip();
      return;
    }
    // a tel: link, so it goes through the same path as every Call button
    const a = document.createElement('a');
    a.href = `tel:${current.phone}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  function startPower() {
    power = true;
    ring();
  }
  function stopPower() {
    power = false;
    stopTimer();
  }
  // the next lead comes up: count down, then ring
  $effect(() => {
    const id = current?.id;
    if (!power || id == null || id === calledId) return;
    stopTimer();
    if (!hasNumber(current)) return void ring();
    countdown = wait;
    timer = setInterval(() => {
      countdown -= 1;
      if (countdown <= 0) ring();
    }, 1000);
    return stopTimer;
  });

  function logged(e) {
    last = { leadId: e.lead.id, dialId: e.dialId, outcome: e.outcome, name: e.name };
    currentId = null;
    skipped = skipped.filter((id) => id !== e.lead.id);
  }

  async function undo() {
    if (!last || busy) return;
    const u = last;
    busy = true;
    try {
      const r = await fetch(`/api/leads/${u.leadId}/dials/${u.dialId}`, { method: 'DELETE' });
      if (!r.ok) throw new Error();
      const j = await r.json().catch(() => ({}));
      last = null;
      // back on that lead to log it again, not to ring it again
      calledId = u.leadId;
      currentId = u.leadId;
      toast(`Took back the ${SDR_OUTCOMES.find((o) => o.key === u.outcome).label.toLowerCase()} on ${u.name}${calendarNote(j.calendar)}`);
      await invalidateAll();
    } catch {
      toast('Could not undo that dial', 'error');
    } finally {
      busy = false;
    }
  }

  function skip() {
    if (!current) return;
    skipped = [...skipped, current.id];
    currentId = null;
  }

  function onkey(e) {
    if (!current || e.target.closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector('[role="dialog"]')) return;
    if (e.key === 's' || e.key === 'S') {
      e.preventDefault();
      skip();
    } else if (e.key === 'z' || e.key === 'Z') {
      e.preventDefault();
      undo();
    }
  }
</script>

<svelte:window onkeydown={onkey} />

<section class="panel dialer">
  <div class="head">
    <div>
      <h2>Dial your list</h2>
      <p class="muted small">
        {#if allQueued.length}
          {allQueued.length} to ring today{due ? `, ${due} ${due === 1 ? 'callback' : 'callbacks'} due first` : ''}. Keys 1 to 5 pick the outcome, then a number picks the reason. S skips, Z undoes.
        {:else}
          Nobody left to ring today.
        {/if}
      </p>
    </div>
    <div class="hacts">
      {#if current && !power}<button class="btn small primary" onclick={startPower}><Icon name="phone" size={15} />Power dial</button>{/if}
      {#if power}<button class="btn small" onclick={stopPower}><Icon name="pause" size={15} />Stop power dial</button>{/if}
      {#if skipped.length}<button class="btn small ghost" onclick={() => (skipped = [])}>Bring back {skipped.length} skipped</button>{/if}
      <button class="btn small ghost" onclick={undo} disabled={!last || busy}><Icon name="undo" size={15} />Undo</button>
    </div>
  </div>

  {#if power && current}
    <div class="power" role="status">
      {#if countdown > 0}
        <span><strong>Calling {leadName(current)} in {countdown}</strong></span>
        <button class="btn small primary" onclick={ring}>Call now</button>
        <button class="btn small ghost" onclick={stopPower}>Pause</button>
      {:else}
        <span><strong>Power dial is on.</strong> Log the outcome and the next lead rings by itself.</span>
      {/if}
      <label class="wait">Wait
        <select value={wait} onchange={(e) => setWait(Number(e.currentTarget.value))}>
          {#each WAITS as n (n)}<option value={n}>{n} seconds</option>{/each}
        </select>
      </label>
    </div>
  {/if}

  {#if current}
    {#key current.id}
      <article class="lead" in:fly={{ x: 40, duration: 320 }}>
        <LeadSummary lead={current} {today} {tz} showScore={page.data.offer?.scoreOn !== false} />
        <LeadPad lead={current} {today} {reasons} onlogged={logged} bind:busy />
        <div class="foot">
          <button class="btn small ghost" onclick={skip}><Icon name="skip" size={14} />Skip for now</button>
          <a class="btn small ghost" href="/leads/{current.id}">Open lead page</a>
          {#if queue.length > 1}<span class="faint small">Next up: {leadName(queue.find((l) => l.id !== current.id))}</span>{/if}
        </div>
      </article>
    {/key}
  {/if}

  {#if !current}
    <div class="empty">
      {#if !leads.length}
        <strong>No leads yet.</strong> Import your spreadsheet to start dialling from it.
      {:else if skipped.length}
        You skipped everyone left. Bring them back to keep going.
      {:else}
        <strong>That's the list done for today.</strong> Callbacks come back on their day, and no-answers come back tomorrow.
      {/if}
    </div>
  {/if}
</section>

<style>
  .dialer {
    padding: 22px;
    margin-bottom: 18px;
    display: grid;
    gap: 16px;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 12px;
  }
  .head p {
    margin: 4px 0 0;
  }
  .hacts {
    display: flex;
    gap: 8px;
    align-items: start;
  }
  .small {
    font-size: 13px;
  }
  .hacts {
    flex-wrap: wrap;
  }
  .power {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding: 10px 14px;
    border-radius: 12px;
    background: var(--blue-soft);
    border: 1px solid color-mix(in srgb, var(--blue) 35%, transparent);
    font-size: 14px;
  }
  .power > span {
    flex: 1 1 220px;
  }
  .wait {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: var(--ink-2);
  }
  .wait select {
    font: inherit;
    color: var(--ink);
    background: var(--raised);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 4px 6px;
  }
  .lead {
    display: grid;
    gap: 14px;
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .foot span {
    margin-left: auto;
  }
  .empty {
    padding: 26px;
    text-align: center;
    color: var(--ink-2);
    border: 1px dashed var(--line);
    border-radius: 14px;
  }
  @media (max-width: 760px) {
    .dialer {
      padding: 16px;
    }
  }
</style>
