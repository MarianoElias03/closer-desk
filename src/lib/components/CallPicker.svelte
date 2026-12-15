<script>
  // The quick call panel that opens from any list: who they are, the outcome to mark off right there,
  // and their lead's history. "Open call page" (or "Open call" in the history) goes to the full page.
  import { fade, fly } from 'svelte/transition';
  import { page } from '$app/state';
  import { goto, invalidateAll, afterNavigate } from '$app/navigation';
  import { picker, closePicker, loadCallPanel, callEntries, callHref } from '$lib/callPicker.svelte.js';
  import { leadMode } from '$lib/leads.js';
  import { CALL_OUTCOMES } from '$lib/stats.js';
  import { time, dayLabel, duration, money, hm12 } from '$lib/fmt.js';
  import { dayKey } from '$lib/time.js';
  import { toast } from '$lib/toast.svelte.js';
  import OutcomePicker from './OutcomePicker.svelte';
  import OutcomeForm from './OutcomeForm.svelte';
  import LeadSummary from './LeadSummary.svelte';
  import LeadHistory from './LeadHistory.svelte';
  import CallEntries from './CallEntries.svelte';
  import Icon from './Icon.svelte';

  let { tz } = $props();
  const d = $derived(picker.data);
  const call = $derived(d?.call);
  const L = $derived(picker.lead);
  const zone = $derived(d?.tz || tz);

  // anything saved elsewhere (or here): show it
  $effect(() => {
    page.data;
    if (picker.open) loadCallPanel();
  });

  // following a link out of it (Open call in the history, a lead): the panel goes
  afterNavigate(() => picker.open && closePicker());

  let ask = $state(null); // the outcome waiting for its why (and a callback's date)
  let saving = $state(false);
  $effect(() => {
    picker.id;
    ask = null;
  });
  async function setOutcome(o) {
    // every outcome needs its why first; "not logged" clears it straight away
    if (o !== 'pending') return (ask = o);
    if (ask) return (ask = null);
    saving = true;
    try {
      const r = await fetch(`/api/calls/${encodeURIComponent(call.id)}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ outcome: 'pending' }) });
      if (!r.ok) throw new Error();
      toast('Outcome cleared');
      await invalidateAll();
    } catch {
      toast('Could not save. Try again.', 'error');
    } finally {
      saving = false;
    }
  }
  const oLabel = $derived(CALL_OUTCOMES.find((x) => x.key === call?.outcome)?.label || '');
  const isPast = $derived(call && new Date(call.end) < new Date());
  const others = $derived(d ? callEntries(d.related || []) : []);

  function full() {
    const href = callHref(picker.id);
    closePicker();
    goto(href);
  }
  const keys = (e) => picker.open && e.key === 'Escape' && !e.target.closest('input, textarea, select') && closePicker();
</script>

<svelte:window onkeydown={keys} />

{#if picker.open}
  <button class="scrim" aria-label="Close" onclick={closePicker} transition:fade={{ duration: 150 }}></button>
  <div class="sheet" role="dialog" aria-modal="true" aria-label="Call" transition:fly={{ x: 420, duration: 220 }}>
    <header>
      <span class="faint small">{call?.kind || 'Call'}</span>
      <span class="acts">
        <button class="btn small primary" onclick={full}><Icon name="external" size={14} />Open call page</button>
        <button class="btn small ghost" onclick={closePicker} aria-label="Close"><Icon name="x" size={16} /></button>
      </span>
    </header>
    {#if picker.error}
      <p class="err small">{picker.error}</p>
    {:else if !call}
      <p class="faint small">Loading</p>
    {:else}
      <div>
        <h2>{call.prospect}</h2>
        <p class="muted when">{dayLabel(dayKey(call.start, zone), { weekday: 'long', day: 'numeric', month: 'long' })}, {time(call.start, zone)} for {duration(call.start, call.end)}</p>
      </div>
      {#if (call.joinUrl && !isPast) || (!L?.lead && (call.phone || call.email))}
        <div class="contact">
          {#if call.joinUrl && !isPast}<a class="btn small primary" href={call.joinUrl} target="_blank" rel="noopener"><Icon name="video" size={15} />Join call</a>{/if}
          {#if call.phone && !L?.lead}<a class="btn small" href="tel:{call.phone.replace(/\s/g, '')}"><Icon name="phone" size={15} />{call.phone}</a>{/if}
          {#if call.email && !L?.lead}<a class="btn small" href="mailto:{call.email}"><Icon name="mail" size={15} />{call.email}</a>{/if}
        </div>
      {/if}

      <section>
        <h3>Outcome</h3>
        <OutcomePicker value={ask || call.outcome} onpick={setOutcome} disabled={saving} />
        {#if ask}
          {#key ask + call.id}<OutcomeForm {call} tz={zone} outcome={ask} onsaved={() => (ask = null)} oncancel={() => (ask = null)} />{/key}
        {:else if call.outcome !== 'pending'}
          <p class="cbline">
            {#if call.subOutcome}
              <span>{oLabel}: {call.subOutcome}{#if call.outcome === 'callback' && call.callbackDate}. Call them back {new Date(call.callbackDate + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}{call.callbackTime ? `, ${hm12(call.callbackTime)}` : ''}{/if}{#if call.outcome === 'closed'}. {call.service ? `${call.service}, ` : ''}{money(call.cash || 0)} collected{/if}</span>
              <button class="btn small ghost" onclick={() => (ask = call.outcome)}>Change</button>
            {:else}
              <span class="missing">{call.outcome === 'callback' && !call.callbackDate ? 'No reason or callback date yet' : 'No sub-outcome yet'}</span>
              <button class="btn small" onclick={() => (ask = call.outcome)}>Add why</button>
            {/if}
          </p>
        {/if}
      </section>

      {#if L?.lead}
        <section>
          <LeadSummary lead={L.lead} today={L.today} tz={L.tz} title="h3" showScore={L.offer?.scoreOn !== false} />
          <a class="btn small leadlink" href="/leads/{L.lead.id}" onclick={closePicker}><Icon name="users" size={14} />Open lead</a>
        </section>
        <section>
          {#key L.lead.id}<LeadHistory lead={L.lead} tz={L.tz} today={L.today} reasons={L.reasons} mode={leadMode(L.offer)} transcripts={L.transcripts} />{/key}
        </section>
      {:else if others.length > 1}
        <section>
          <h3>Calls with {call.prospect}</h3>
          <CallEntries entries={others} tz={zone} current={{ id: call.id, rec: null }} onpick={closePicker} />
        </section>
      {/if}
    {/if}
  </div>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 60;
    border: 0;
    padding: 0;
    background: rgb(10 15 30 / 0.35);
    cursor: default;
  }
  .sheet {
    position: fixed;
    z-index: 61;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(460px, 100vw);
    overflow-y: auto;
    display: grid;
    align-content: start;
    gap: 14px;
    padding: 16px 18px 28px;
    background: var(--surface, #fff);
    border-left: 1px solid var(--line);
    box-shadow: -12px 0 32px rgb(10 15 30 / 0.12);
    /* one column that never grows past the panel (nothing scrolls sideways) */
    grid-template-columns: minmax(0, 1fr);
    overflow-x: hidden;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .acts {
    display: flex;
    gap: 6px;
  }
  h2 {
    margin: 0;
  }
  h3 {
    margin: 0 0 8px;
    font-size: 14px;
  }
  .when {
    margin: 4px 0 0;
  }
  .contact {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .contact .btn {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  section {
    border-top: 1px solid var(--line-2);
    padding-top: 12px;
  }
  .cbline {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin: 10px 0 0;
  }
  .missing {
    color: var(--red);
  }
  .leadlink {
    margin-top: 8px;
  }
  .small {
    margin: 0;
    font-size: 12.5px;
  }
  .err {
    color: var(--red);
  }
</style>
