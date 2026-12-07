<script>
  import { flip } from 'svelte/animate';
  import { fade, slide } from 'svelte/transition';
  import { page } from '$app/state';
  import { goto, invalidateAll } from '$app/navigation';
  import Icon from '$lib/components/Icon.svelte';
  import CallRow from '$lib/components/CallRow.svelte';
  import CallDrawer from '$lib/components/CallDrawer.svelte';
  import { dayLabel, money } from '$lib/fmt.js';
  import { CALL_OUTCOMES } from '$lib/stats.js';
  import { dayKey } from '$lib/time.js';
  import { toast } from '$lib/toast.svelte.js';
  import { LENGTHS, lengthLabel, lastLength, rememberLength } from '$lib/callLength.js';

  let { data } = $props();
  const tz = $derived(data.tz);

  const FILTERS = [
    { key: 'upcoming', label: 'Upcoming' },
    { key: 'needs', label: 'Needs outcome' },
    { key: 'past', label: 'Past' },
    { key: 'rec', label: 'With recording' }
  ];
  let filter = $state(page.url.searchParams.get('f') || 'upcoming');
  let q = $state('');
  // Past (and With recording): narrow to one outcome
  let outcomeF = $state(page.url.searchParams.get('o') || '');
  let subF = $state(page.url.searchParams.get('r') || ''); // a sub-outcome; '-' = none logged
  const outcomeOn = $derived(filter === 'past' || filter === 'rec');
  // the reasons report above can change these through the address
  $effect(() => {
    const sp = page.url.searchParams;
    filter = sp.get('f') || 'upcoming';
    outcomeF = sp.get('o') || '';
    subF = sp.get('r') || '';
  });

  const now = Date.now();
  const counts = $derived({
    upcoming: data.calls.filter((c) => new Date(c.end) >= now).length,
    needs: data.calls.filter((c) => new Date(c.start) < now && c.outcome === 'pending').length,
    past: data.calls.filter((c) => new Date(c.start) < now).length,
    rec: data.calls.filter((c) => c.fathom || c.files).length
  });

  const shown = $derived.by(() => {
    let list = data.calls.filter((c) => {
      const past = new Date(c.start) < now;
      if (filter === 'upcoming') return new Date(c.end) >= now;
      if (filter === 'needs') return past && c.outcome === 'pending';
      if (filter === 'past') return past;
      if (filter === 'rec') return !!(c.fathom || c.files);
      return true;
    });
    if (outcomeOn && outcomeF) list = list.filter((c) => c.outcome === outcomeF);
    if (outcomeOn && outcomeF && subF) list = list.filter((c) => (subF === '-' ? !c.subOutcome : c.subOutcome === subF));
    if (q.trim()) {
      const s = q.trim().toLowerCase();
      list = list.filter((c) => [c.prospect, c.email, c.phone, c.title].some((x) => x?.toLowerCase().includes(s)));
    }
    if (filter !== 'upcoming') list = [...list].reverse();
    const groups = [];
    for (const c of list) {
      const k = dayKey(c.start, tz);
      if (groups.at(-1)?.key !== k) groups.push({ key: k, calls: [] });
      groups.at(-1).calls.push(c);
    }
    return groups;
  });

  function setFilter(k) {
    filter = k;
    syncUrl();
  }
  function setOutcomeF(e) {
    outcomeF = e.currentTarget.value;
    subF = '';
    syncUrl();
  }
  function setSubF(e) {
    subF = e.currentTarget.value;
    syncUrl();
  }
  function syncUrl() {
    const u = new URL(page.url);
    u.searchParams.set('f', filter);
    if (outcomeF && outcomeOn) u.searchParams.set('o', outcomeF);
    else u.searchParams.delete('o');
    if (subF && outcomeF && outcomeOn) u.searchParams.set('r', subF);
    else u.searchParams.delete('r');
    goto(u, { replaceState: true, noScroll: true, keepFocus: true });
  }
  // how many of the calls on this tab have each outcome
  const outcomeCounts = $derived.by(() => {
    const m = {};
    for (const c of data.calls) {
      const past = new Date(c.start) < now;
      if (filter === 'past' ? past : filter === 'rec' ? !!(c.fathom || c.files) : false) m[c.outcome] = (m[c.outcome] || 0) + 1;
    }
    return m;
  });
  // the reasons used on calls with the chosen outcome (on this tab), most used first
  const subCounts = $derived.by(() => {
    const m = new Map();
    for (const c of data.calls) {
      const past = new Date(c.start) < now;
      if (c.outcome !== outcomeF || !(filter === 'past' ? past : filter === 'rec' ? !!(c.fathom || c.files) : false)) continue;
      const k = c.subOutcome || '-';
      m.set(k, (m.get(k) || 0) + 1);
    }
    if (subF && !m.has(subF)) m.set(subF, 0);
    return [...m].sort((a, b) => (a[0] === '-') - (b[0] === '-') || b[1] - a[1]);
  });

  // /closing?open=<id> (from a lead's booked call) opens that call's drawer
  let openId = $state(page.url.searchParams.get('open'));
  const openCall = $derived(openId ? data.calls.find((c) => c.id === openId) : null);

  // add a call that is not on the calendar
  let adding = $state(false);
  // the call types are this offer's calendar keywords (Settings > Offers); one keyword = fixed
  const kinds = $derived(
    String(data.offer?.keywords || '')
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean)
  );
  const blank = () => ({ prospect: '', phone: '', email: '', date: '', time: '', kind: kinds[0] || 'Sales call', mins: lastLength(kinds[0] || 'Sales call', 45) });
  let form = $state(blank());
  $effect(() => {
    if (!kinds.includes(form.kind)) form.kind = kinds[0] || 'Sales call';
  });
  // switching the type brings up the length you last used for that type
  let lastKind = form.kind;
  $effect(() => {
    if (form.kind !== lastKind) {
      lastKind = form.kind;
      form.mins = lastLength(form.kind, form.mins);
    }
  });
  async function addCall(e) {
    e.preventDefault();
    if (!form.prospect || !form.date || !form.time) return toast('Add a name, date and time', 'error');
    const start = new Date(`${form.date}T${form.time}:00+10:00`).toISOString();
    const end = new Date(new Date(start).getTime() + form.mins * 60000).toISOString();
    rememberLength(form.kind, form.mins);
    const r = await fetch('/api/calls', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...form, start, end })
    });
    if (!r.ok) return toast('Could not add the call', 'error');
    toast(`Added ${form.prospect}`);
    adding = false;
    form = blank();
    invalidateAll();
  }
</script>

<header class="top" id="calls">
  <div>
    <h2>Calls</h2>
    <p class="muted">Every sales call from your calendar. Open one to log the outcome, cash and notes, and to see its Fathom recording or attach one you downloaded. Logging an outcome updates that day's numbers above.</p>
  </div>
  <button class="btn" onclick={() => (adding = !adding)}><Icon name="plus" size={16} />Add a call</button>
</header>

{#if adding}
  <form class="panel add" onsubmit={addCall} transition:slide={{ duration: 260 }}>
    <label class="field">Name<input bind:value={form.prospect} required /></label>
    <label class="field">Phone<input bind:value={form.phone} inputmode="tel" /></label>
    <label class="field">Email<input bind:value={form.email} type="email" /></label>
    <label class="field">Date<input bind:value={form.date} type="date" required /></label>
    <label class="field">Time<input bind:value={form.time} type="time" required /></label>
    {#if kinds.length > 1}
      <label class="field">Type<select bind:value={form.kind}>{#each kinds as k}<option value={k}>{k}</option>{/each}</select></label>
    {:else}
      <div class="field">Type<span class="fixed" title="From this offer's calendar keywords (Offers)">{form.kind}</span></div>
    {/if}
    <label class="field">Length<select bind:value={form.mins}>{#each LENGTHS as m}<option value={m}>{lengthLabel(m)}</option>{/each}</select></label>
    <div class="add-actions">
      <button type="button" class="btn ghost" onclick={() => (adding = false)}>Cancel</button>
      <button class="btn primary">Add call</button>
    </div>
  </form>
{/if}

<div class="bar">
  <div class="tabs" role="tablist">
    {#each FILTERS as f}
      <button role="tab" aria-selected={filter === f.key} class:on={filter === f.key} onclick={() => setFilter(f.key)}>
        {f.label}<span class="n num" class:alert={f.key === 'needs' && counts.needs}>{counts[f.key]}</span>
      </button>
    {/each}
  </div>
  <div class="right">
  {#if outcomeOn}
    <label class="ofilter" class:set={outcomeF}>
      <span class="sr">Outcome</span>
      <select value={outcomeF} onchange={setOutcomeF} aria-label="Filter by outcome">
        <option value="">All outcomes</option>
        {#each CALL_OUTCOMES as o}
          <option value={o.key}>{o.label} ({outcomeCounts[o.key] || 0})</option>
        {/each}
      </select>
    </label>
    {#if outcomeF}
      <label class="ofilter" class:set={subF}>
        <span class="sr">Reason</span>
        <select value={subF} onchange={setSubF} aria-label="Filter by reason">
          <option value="">All reasons</option>
          {#each subCounts as [k, n]}
            <option value={k}>{k === '-' ? 'No reason logged' : k} ({n})</option>
          {/each}
        </select>
      </label>
    {/if}
  {/if}
  <label class="search">
    <Icon name="search" size={16} />
    <input bind:value={q} placeholder="Search name, phone or email" aria-label="Search calls" />
  </label>
  </div>
</div>

{#if shown.length}
  {#each shown as g (g.key)}
    <section class="day" in:fade={{ duration: 200 }}>
      <h3>
        {dayLabel(g.key, { weekday: 'long', day: 'numeric', month: 'long' })}
        {#if g.key === data.today}<span class="today">Today</span>{/if}
      </h3>
      <div class="list">
        {#each g.calls as c (c.id)}
          <div animate:flip={{ duration: 260 }}>
            <CallRow call={c} {tz} onopen={(x) => (openId = x.id)} />
          </div>
        {/each}
      </div>
    </section>
  {/each}
{:else}
  <div class="empty panel">
    {#if q}
      <p>No calls match "{q}".</p>
    {:else if outcomeOn && outcomeF}
      <p><strong>No {filter === 'rec' ? 'recorded' : 'past'} calls marked {CALL_OUTCOMES.find((o) => o.key === outcomeF)?.label || outcomeF}.</strong></p>
      <p><button class="btn small" onclick={() => setOutcomeF({ currentTarget: { value: '' } })}>Show all outcomes</button></p>
      <p class="muted small">The list goes back 120 days.</p>
    {:else if filter === 'needs'}
      <p><strong>Every past call has an outcome.</strong></p>
    {:else}
      <p><strong>No calls here yet.</strong></p>
      <p class="muted">Press Sync now to pull your calendar, or add a call by hand.</p>
    {/if}
  </div>
{/if}

{#if openCall}
  <CallDrawer call={openCall} {tz} recordings={data.recordings} onclose={() => (openId = null)} />
{/if}

<style>
  .fixed {
    display: flex;
    align-items: center;
    min-height: 40px;
    padding: 0 12px;
    border-radius: 10px;
    background: var(--surface);
    font-weight: 600;
  }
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
  .add {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 14px;
    padding: 20px;
    margin-bottom: 20px;
  }
  .add-actions {
    grid-column: 1 / -1;
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 18px;
  }
  .tabs {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 4px;
    border-radius: 12px;
    background: var(--surface);
    border: 1px solid var(--line-2);
  }
  .tabs button {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 34px;
    padding: 0 12px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    font-weight: 600;
    font-size: 14px;
    color: var(--ink-2);
    transition: background 0.2s, color 0.2s;
  }
  .tabs button.on {
    background: var(--ink);
    color: var(--chalk);
  }
  .n {
    font-size: 12px;
    font-weight: 700;
    opacity: 0.75;
  }
  .n.alert {
    color: #fff;
    background: var(--red);
    border-radius: 999px;
    padding: 0 7px;
    opacity: 1;
  }
  .right {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .right .search {
    width: 300px;
    min-width: 0;
  }
  @media (max-width: 700px) {
    .right {
      flex-wrap: wrap;
      width: 100%;
    }
    .right .search {
      width: 100%;
    }
  }
  .ofilter select {
    height: 42px;
    padding: 0 12px;
    border-radius: 12px;
    border: 1px solid var(--line-2);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
  }
  .ofilter.set select {
    border-color: var(--blue);
    color: var(--blue);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 42px;
    padding: 0 12px;
    border-radius: 12px;
    border: 1px solid var(--line-2);
    background: var(--surface);
    color: var(--ink-3);
    min-width: min(320px, 100%);
  }
  .search input {
    border: 0;
    background: transparent;
    outline: none;
    flex: 1;
    color: var(--ink);
  }
  .search:focus-within {
    border-color: var(--focus);
  }
  .day {
    margin-bottom: 22px;
  }
  .day h3 {
    display: flex;
    gap: 10px;
    align-items: center;
    margin-bottom: 10px;
    font-size: 14px;
    color: var(--ink-2);
  }
  .today {
    font-size: 11.5px;
    color: #fff;
    background: var(--blue);
    padding: 1px 8px;
    border-radius: 999px;
  }
  .list {
    display: grid;
    gap: 8px;
  }
  .empty {
    padding: 28px;
    text-align: center;
  }
  .empty p {
    margin: 0 0 4px;
  }
  @media (max-width: 700px) {
    .add {
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
