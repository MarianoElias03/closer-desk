<script>
  // Marking a call as Callback asks when to call them back. Nothing is saved until a date is picked.
  import { invalidateAll } from '$app/navigation';
  import { addDays, dayKey } from '$lib/time.js';
  import { toast } from '$lib/toast.svelte.js';
  import { hm12 } from '$lib/fmt.js';

  // call: the call; tz: timezone; onsaved / oncancel: after saving or backing out
  let { call, tz, onsaved = () => {}, oncancel = () => {} } = $props();

  const today = dayKey(Date.now(), tz);
  let date = $state(call.callbackDate || '');
  let time = $state(call.callbackTime || '');
  let busy = $state(false);
  let box = $state(null);
  const quick = [
    ['Tomorrow', 1],
    ['In 2 days', 2],
    ['Next week', 7],
    ['In 2 weeks', 14]
  ];

  $effect(() => {
    box?.focus();
  });

  async function save(e) {
    e?.preventDefault();
    e?.stopPropagation();
    if (!date) return toast('Pick the date to call them back', 'error');
    busy = true;
    try {
      const r = await fetch(`/api/calls/${encodeURIComponent(call.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ outcome: 'callback', callbackDate: date, callbackTime: time || null })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not save it');
      toast(`${call.prospect}: call back ${new Date(date + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}${time ? `, ${hm12(time)}` : ''}`);
      onsaved();
      await invalidateAll();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<form class="cbd" onsubmit={save} onclick={(e) => e.stopPropagation()} onkeydown={(e) => (e.stopPropagation(), e.key === 'Escape' && oncancel())}>
  <span class="k">Call them back on</span>
  <div class="row">
    {#each quick as [label, n]}
      <button type="button" class="btn small" class:primary={date === addDays(today, n)} onclick={() => (date = addDays(today, n))}>{label}</button>
    {/each}
  </div>
  <div class="row">
    <input type="date" bind:this={box} bind:value={date} min={today} required aria-label="Callback date" />
    <input type="time" bind:value={time} aria-label="Callback time (optional)" title="Optional" />
    <span class="faint small">Time is optional</span>
  </div>
  <div class="row end">
    <button type="button" class="btn small ghost" onclick={oncancel} disabled={busy}>Cancel</button>
    <button class="btn small primary" disabled={busy || !date}>{busy ? 'Saving' : 'Save callback'}</button>
  </div>
</form>

<style>
  .cbd {
    display: grid;
    gap: 8px;
    padding: 12px;
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, var(--yellow, #e0a800) 55%, var(--line));
    background: color-mix(in srgb, var(--yellow, #e0a800) 8%, var(--raised, #fff));
    cursor: default;
  }
  .k {
    font-size: 13px;
    font-weight: 700;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .end {
    justify-content: flex-end;
  }
  input {
    height: 32px;
    border-radius: 8px;
    border: 1px solid var(--line);
    padding: 0 8px;
    font: inherit;
    font-size: 13px;
  }
  .small {
    font-size: 12px;
  }
</style>
