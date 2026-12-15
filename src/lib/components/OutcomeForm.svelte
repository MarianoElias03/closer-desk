<script>
  // Logging an outcome on a closing call asks why (the sub-outcome, e.g. "Not interested: too
  // expensive"), and a Callback also asks when. Nothing is saved until the why is picked.
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import { addDays, dayKey } from '$lib/time.js';
  import { toast } from '$lib/toast.svelte.js';
  import { hm12, money } from '$lib/fmt.js';
  import { CALL_OUTCOMES, closeReasonOptions } from '$lib/stats.js';

  // call: the call; outcome: the one being logged; onsaved / oncancel: after saving or backing out
  // onsave(body): save it some other way (a lead closed from its page); returns true when saved
  let { call, outcome, tz, onsaved = () => {}, oncancel = () => {}, onsave = null } = $props();

  const label = $derived(CALL_OUTCOMES.find((o) => o.key === outcome)?.label || outcome);
  const options = $derived(closeReasonOptions(outcome, page.data.closeReasons || {}).slice(0, 12));
  const isCb = $derived(outcome === 'callback');
  // a close also needs the package they bought (from the offer's services) and the cash collected
  const isClose = $derived(outcome === 'closed');
  const services = $derived(((page.data.offers || []).find((o) => o.id === call.offerId) || page.data.offer)?.services || []);
  let service = $state(call.outcome === 'closed' ? call.service || '' : '');
  let cash = $state(call.outcome === 'closed' && call.cash ? String(call.cash) : '');
  function pickService(sv) {
    service = sv.name;
    if (sv.price != null) cash = String(sv.price); // paid in full unless you change it
  }
  const closeReady = $derived(!isClose || ((!services.length || service) && cash !== '' && Number(cash) >= 0));
  // keep what's already there when changing the same outcome (e.g. a new callback date)
  const had = call.outcome === outcome ? call.subOutcome || '' : '';
  const listed = closeReasonOptions(outcome, page.data.closeReasons || {}).includes(had);
  let sub = $state(listed ? had : ''); // a chip
  let other = $state(listed ? '' : had); // or typed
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
  const why = $derived(sub || other.trim());

  async function save(reason = why) {
    if (!reason) return toast('Pick why first', 'error');
    if (isCb && !date) return toast('Pick the date to call them back', 'error');
    if (isClose && services.length && !service) return toast('Pick the package they bought', 'error');
    if (isClose && (cash === '' || !(Number(cash) >= 0))) return toast('Put in the cash collected', 'error');
    busy = true;
    try {
      const body = { outcome, subOutcome: reason, ...(isCb ? { callbackDate: date, callbackTime: time || null } : {}), ...(isClose ? { service, cash: Number(cash) } : {}) };
      if (onsave) {
        if (!(await onsave(body))) return;
      } else {
        const r = await fetch(`/api/calls/${encodeURIComponent(call.id)}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.message || 'Could not save it');
      }
      const sold = isClose ? `, ${service ? `${service}, ` : ''}${money(Number(cash))} collected` : '';
      const when = isCb ? `, call back ${new Date(date + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}${time ? ` ${hm12(time)}` : ''}` : '';
      toast(`${call.prospect}: ${label.toLowerCase()}, ${reason[0].toLowerCase()}${reason.slice(1)}${when}${sold}`);
      onsaved();
      await invalidateAll();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }
  // a reason chip saves straight away, unless a callback still needs its date or a close its package and cash
  function pick(r) {
    sub = r;
    other = '';
    if ((!isCb || date) && !isClose) save(r);
  }
  function keys(e) {
    e.stopPropagation();
    if (e.key === 'Escape') return oncancel();
    if (e.target.closest('input')) return;
    const n = Number(e.key);
    if (n >= 1 && n <= Math.min(9, options.length)) (e.preventDefault(), pick(options[n - 1]));
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<div class="of" onclick={(e) => e.stopPropagation()} onkeydown={keys} bind:this={box} tabindex="-1" role="group" aria-label="{label}: why">
  <div class="top">
    <span class="k">{label}: why?</span>
    <span class="faint hint">{isCb ? 'Pick why and when' : isClose ? 'Pick why, the package and the cash' : 'Pick one to log it'}. Keys 1 to {Math.min(9, options.length)}, Esc to cancel</span>
  </div>
  <div class="chips">
    {#each options as r, i}
      <button type="button" class="rc" class:on={sub === r} onclick={() => pick(r)} disabled={busy}>{#if i < 9}<span class="n">{i + 1}</span>{/if}{r}</button>
    {/each}
  </div>
  <form class="own" onsubmit={(e) => (e.preventDefault(), other.trim() && (!isCb || date) && closeReady && save(other.trim()))}>
    <input bind:value={other} oninput={() => (sub = '')} placeholder="Other reason" aria-label="Other reason" maxlength="80" />
    {#if !isCb && !isClose}<button class="btn small primary" disabled={busy || !other.trim()}>Log with this</button>{/if}
  </form>

  {#if isClose}
    {#if services.length}
      <span class="k">Package sold</span>
      <div class="chips">
        {#each services as sv}
          <button type="button" class="rc" class:on={service === sv.name} onclick={() => pickService(sv)} disabled={busy}>{sv.name}{#if sv.price != null}<span class="faint">&nbsp;{money(sv.price)}</span>{/if}</button>
        {/each}
      </div>
    {:else}
      <p class="faint small">Add the packages you sell to this offer in Offers, and you can pick which one they bought here.</p>
    {/if}
    <label class="cash">
      <span class="k">Cash collected</span>
      <span class="row"><span class="faint">$</span><input type="number" min="0" step="0.01" inputmode="decimal" bind:value={cash} placeholder="0" aria-label="Cash collected (AUD)" /></span>
      <span class="faint small">What they paid today. Change it for a deposit or payment plan.</span>
    </label>
  {/if}

  {#if isCb}
    <span class="k">Call them back on</span>
    <div class="row">
      {#each quick as [l, n]}
        <button type="button" class="btn small" class:primary={date === addDays(today, n)} onclick={() => (date = addDays(today, n))}>{l}</button>
      {/each}
    </div>
    <div class="row">
      <input type="date" bind:value={date} min={today} required aria-label="Callback date" />
      <input type="time" bind:value={time} aria-label="Callback time (optional)" title="Optional" />
      <span class="faint small">Time is optional</span>
    </div>
  {/if}

  <div class="row end">
    <button type="button" class="btn small ghost" onclick={oncancel} disabled={busy}>Cancel</button>
    {#if isCb}<button type="button" class="btn small primary" onclick={() => save()} disabled={busy || !why || !date}>{busy ? 'Saving' : 'Save callback'}</button>{/if}
    {#if isClose}<button type="button" class="btn small primary" onclick={() => save()} disabled={busy || !why || !closeReady}>{busy ? 'Saving' : 'Save close'}</button>{/if}
  </div>
</div>

<style>
  .of {
    display: grid;
    gap: 8px;
    padding: 12px;
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, var(--blue) 35%, var(--line));
    background: color-mix(in srgb, var(--blue) 5%, var(--raised, #fff));
    cursor: default;
    outline: none;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    align-items: baseline;
  }
  .k {
    font-size: 13px;
    font-weight: 700;
  }
  .rc.on .faint {
    color: inherit;
    opacity: 0.75;
  }
  .cash {
    display: grid;
    gap: 4px;
  }
  .cash input {
    width: 140px;
  }
  .hint {
    font-size: 11.5px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .rc {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    height: 30px;
    padding: 0 10px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--raised, #fff);
    color: var(--ink);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .rc:hover {
    border-color: var(--blue);
  }
  .rc.on {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--chalk, #fff);
  }
  .n {
    font-size: 10.5px;
    opacity: 0.6;
  }
  .own {
    display: flex;
    gap: 6px;
  }
  .own input {
    flex: 1;
    min-width: 0;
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
