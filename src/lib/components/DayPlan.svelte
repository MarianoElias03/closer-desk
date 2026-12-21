<script>
  // Settings > Business hours > Your day plan: blocks of the working week (an hour of admin, two hours of
  // focused dialling...). Only in Closer Desk: never on Google Calendar, so leads can still book these times.
  import { page } from '$app/state';
  import { invalidateAll } from '$app/navigation';
  import Icon from './Icon.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { BLOCK_KINDS, DAY_NAMES, kindOf, hm, toMin } from '$lib/hours.js';

  let blocks = $state([...(page.data.blocks || [])]);
  $effect(() => {
    blocks = [...(page.data.blocks || [])];
  });
  let editing = $state(null); // { id?, label, kind, start, end, days }
  let saving = $state(false);
  const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first

  function daysLabel(days) {
    const d = ORDER.filter((x) => days.includes(x));
    if (d.length === 7) return 'Every day';
    const idx = d.map((x) => ORDER.indexOf(x));
    const run = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
    if (run && d.length >= 3) return `${DAY_NAMES[d[0]]} to ${DAY_NAMES[d.at(-1)]}`;
    return d.map((x) => DAY_NAMES[x]).join(', ');
  }
  const sorted = $derived([...blocks].sort((a, b) => toMin(a.start) - toMin(b.start) || ORDER.indexOf(a.days[0]) - ORDER.indexOf(b.days[0])));

  async function put(next, msg) {
    saving = true;
    try {
      const r = await fetch('/api/settings/blocks', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ blocks: next }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not save your plan');
      blocks = j.blocks;
      toast(msg);
      await invalidateAll();
      return true;
    } catch (e) {
      toast(e.message, 'error');
      return false;
    } finally {
      saving = false;
    }
  }
  function add() {
    const h = page.data.hours || { start: '08:00', end: '20:00' };
    editing = { id: null, label: '', kind: 'dialling', start: h.start, end: `${String(Math.min(23, Number(h.start.slice(0, 2)) + 1)).padStart(2, '0')}:${h.start.slice(3)}`, days: [1, 2, 3, 4, 5] };
  }
  async function save(e) {
    e.preventDefault();
    const b = { ...editing, days: [...editing.days] };
    const next = b.id ? blocks.map((x) => (x.id === b.id ? b : x)) : [...blocks, b];
    if (await put(next, b.id ? 'Block saved' : 'Block added')) editing = null;
  }
  const remove = (b) => put(blocks.filter((x) => x.id !== b.id), `${b.label} taken off your plan`);
  const toggleDay = (d) => (editing.days = editing.days.includes(d) ? editing.days.filter((x) => x !== d) : [...editing.days, d]);
</script>

<div class="plan">
  <div class="phead">
    <div>
      <h3>Your day plan</h3>
      <p class="faint small">Split your day into blocks, like an hour of admin and two hours of focused dialling. They show on Today and the Calendar, and tasks set for admin time remind you when it starts. <b>Only in Closer Desk:</b> nothing goes on your Google Calendar, so leads can still book these times.</p>
    </div>
    {#if !editing}<button class="btn small" onclick={add}><Icon name="plus" size={14} />Add a block</button>{/if}
  </div>

  {#if sorted.length}
    <ul class="blocks">
      {#each sorted as b (b.id)}
        <li class="t-{kindOf(b.kind).tone}">
          <i></i>
          <span class="bn"><b>{b.label}</b><span class="faint small">{hm(b.start)} to {hm(b.end)} · {daysLabel(b.days)}</span></span>
          <button class="btn small ghost" onclick={() => (editing = { ...b, days: [...b.days] })} disabled={saving}>Edit</button>
          <button class="btn small ghost" onclick={() => remove(b)} disabled={saving} aria-label="Remove {b.label}"><Icon name="trash" size={14} /></button>
        </li>
      {/each}
    </ul>
  {:else if !editing}
    <p class="faint small">No blocks yet.</p>
  {/if}

  {#if editing}
    <form class="bedit" onsubmit={save}>
      <div class="row2">
        <label class="field">Name<input bind:value={editing.label} placeholder="Focused dialling" /></label>
        <label class="field">Kind
          <select bind:value={editing.kind}>{#each BLOCK_KINDS as k (k.key)}<option value={k.key}>{k.label}</option>{/each}</select>
        </label>
        <label class="field">From<input type="time" step="900" bind:value={editing.start} required /></label>
        <label class="field">To<input type="time" step="900" bind:value={editing.end} required /></label>
      </div>
      <div class="days" role="group" aria-label="Days">
        {#each ORDER as d (d)}
          <button type="button" class="day" class:on={editing.days.includes(d)} aria-pressed={editing.days.includes(d)} onclick={() => toggleDay(d)}>{DAY_NAMES[d]}</button>
        {/each}
      </div>
      <div class="acts">
        <button type="button" class="btn small ghost" onclick={() => (editing = null)}>Cancel</button>
        <button class="btn small primary" disabled={saving}>{saving ? 'Saving…' : editing.id ? 'Save block' : 'Add block'}</button>
      </div>
    </form>
  {/if}
</div>

<style>
  .plan {
    display: grid;
    gap: 12px;
    margin-top: 18px;
    padding-top: 16px;
    border-top: 1px solid var(--line-2);
  }
  .phead {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 10px;
    align-items: start;
  }
  .phead > div {
    flex: 1 1 260px;
  }
  h3 {
    margin: 0 0 4px;
    font-size: 16px;
  }
  .phead p {
    margin: 0;
  }
  .blocks {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  .blocks li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 6px 6px 12px;
    border-radius: 10px;
    background: var(--tone-soft);
  }
  .blocks i {
    width: 10px;
    height: 10px;
    border-radius: 3px;
    background: var(--tone);
    flex: none;
  }
  .bn {
    flex: 1;
    display: grid;
    min-width: 0;
  }
  .bedit {
    display: grid;
    gap: 10px;
    padding: 14px;
    border-radius: 12px;
    border: 1px solid var(--line);
  }
  .row2 {
    display: grid;
    grid-template-columns: 1.4fr 1fr 0.8fr 0.8fr;
    gap: 10px;
  }
  .row2 > label {
    min-width: 0;
  }
  @media (max-width: 640px) {
    .row2 {
      grid-template-columns: 1fr 1fr;
    }
  }
  .days {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .day {
    min-width: 46px;
    padding: 6px 10px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--raised);
    color: var(--ink-2);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
  }
  .day.on {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--raised);
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
