<script>
  import { fly, fade } from 'svelte/transition';
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import Icon from './Icon.svelte';
  import OutcomePicker from './OutcomePicker.svelte';
  import BookingPanel from './BookingPanel.svelte';
  import CallFiles from './CallFiles.svelte';
  import OutcomeForm from './OutcomeForm.svelte';
  import FormAnswers from './FormAnswers.svelte';
  import CallReview from './CallReview.svelte';
  import { CALL_OUTCOMES } from '$lib/stats.js';
  import { time, dayLabel, duration, money, hm12 } from '$lib/fmt.js';
  import { dayKey } from '$lib/time.js';
  import { md } from '$lib/md.js';
  import { toast } from '$lib/toast.svelte.js';

  let { call, tz, recordings = [], onclose } = $props();

  let outcome = $state(call.outcome);
  let cash = $state(call.cash || '');
  let notes = $state(call.notes || '');
  let fathomUrl = $state(call.fathom && !call.fathom.id ? call.fathom.url : '');
  let pickRec = $state('');
  let saving = $state(false);

  async function patch(body, msg) {
    saving = true;
    try {
      const r = await fetch(`/api/calls/${encodeURIComponent(call.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!r.ok) throw new Error();
      if (msg) toast(msg);
      await invalidateAll();
    } catch {
      toast('Could not save. Try again.', 'error');
    } finally {
      saving = false;
    }
  }

  let ask = $state(null); // the outcome waiting for its why (and a callback's date)
  function setOutcome(o) {
    // every outcome needs its why first (a callback its date too); nothing changes until it's saved
    if (o !== 'pending') return (ask = o);
    // pressing the outcome you're being asked about again just closes the question
    if (ask) return (ask = null);
    ask = null;
    outcome = o;
    patch({ outcome: o }, 'Outcome cleared');
  }
  const oLabel = $derived(CALL_OUTCOMES.find((x) => x.key === call.outcome)?.label || '');
  const saveDetails = () => patch({ cash: Number(cash) || 0, notes, fathomManualUrl: fathomUrl || null }, 'Call saved');
  const linkRec = () => pickRec && patch({ fathomId: pickRec }, 'Recording linked');
  const offers = $derived((page.data.offers || []).filter((o) => !o.archived || o.id === call.offerId));
  async function moveTo(e) {
    const id = Number(e.currentTarget.value);
    const to = offers.find((o) => o.id === id);
    if (!to || id === call.offerId) return;
    await patch({ offerId: id }, `Moved to ${to.name}`);
    onclose();
  }
  const unlink = () => patch({ fathomId: null, fathomManualUrl: null }, 'Recording unlinked');

  // their own link: their details go in the form's hidden fields, so the answer lands on this call
  async function copyFormLink() {
    const u = new URL(page.data.preForm.url);
    if (call.email) u.searchParams.set('email', call.email);
    if (call.phone) u.searchParams.set('phone', call.phone);
    if (call.prospect) u.searchParams.set('name', call.prospect.trim());
    try {
      await navigator.clipboard.writeText(u.toString());
      toast(`Form link for ${call.prospect} copied`);
    } catch {
      toast('Could not copy it', 'error');
    }
  }

  const BOOKED = [
    ['me', 'I booked it (SDR)'],
    ['direct', 'They booked in directly']
  ];
  const setBookedBy = (k) => patch({ bookedBy: k }, k === 'me' ? 'Marked as booked by you' : k === 'direct' ? 'Marked as booked in directly' : 'Back to the guess');

  const isPast = $derived(new Date(call.end) < new Date());
  function onkey(e) {
    if (e.key === 'Escape') onclose();
  }
</script>

<svelte:window onkeydown={onkey} />

<div class="scrim" transition:fade={{ duration: 180 }} onclick={onclose} role="presentation"></div>
<div class="drawer" transition:fly={{ x: 640, duration: 340, opacity: 1 }} aria-label="Call details" role="dialog" aria-modal="true">
  <header>
    <div>
      <span class="kind">{call.kind}</span>
      <h2>{call.prospect}</h2>
      <p class="muted when">
        {dayLabel(dayKey(call.start, tz), { weekday: 'long', day: 'numeric', month: 'long' })}, {time(call.start, tz)} for {duration(call.start, call.end)}
      </p>
    </div>
    <button class="btn ghost small" onclick={onclose} aria-label="Close"><Icon name="x" /></button>
  </header>

  <div class="body">
    <div class="contact">
      {#if call.phone}<a class="btn small" href="tel:{call.phone.replace(/\s/g, '')}"><Icon name="phone" size={15} />{call.phone}</a>{/if}
      {#if call.email}<a class="btn small" href="mailto:{call.email}"><Icon name="mail" size={15} />{call.email}</a>{/if}
      {#if call.leadId}<a class="btn small" href="/leads/{call.leadId}"><Icon name="users" size={15} />Open lead</a>{/if}
      {#if call.leadId && !isPast}<a class="btn small" href="/leads/{call.leadId}?precall=1#precall"><Icon name="mail" size={15} />Send pre-call info</a>{/if}
      {#if call.joinUrl && !isPast}<a class="btn small primary" href={call.joinUrl} target="_blank" rel="noopener"><Icon name="video" size={15} />Join call</a>{/if}
    </div>

    {#if call.form || page.data.preForm}
      <section>
        <h3>Pre-call form</h3>
        {#if call.form}
          {#key call.form.id}<FormAnswers form={call.form} />{/key}
        {:else}
          <p class="cbline"><span class="faint">No form from them yet.</span>
            <button class="btn small" onclick={copyFormLink}><Icon name="link" size={15} />Copy their form link</button></p>
        {/if}
      </section>
    {/if}

    <section>
      <h3>Outcome</h3>
      <OutcomePicker value={ask || outcome} onpick={setOutcome} disabled={saving} />
      {#if ask}
        {#key ask}<OutcomeForm {call} {tz} outcome={ask} onsaved={() => ((outcome = ask), (ask = null))} oncancel={() => (ask = null)} />{/key}
      {:else if call.outcome !== 'pending'}
        <p class="cbline">
          {#if call.subOutcome}
            <span>{oLabel}: {call.subOutcome}{#if call.outcome === 'callback' && call.callbackDate}. Call them back {new Date(call.callbackDate + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}{call.callbackTime ? `, ${hm12(call.callbackTime)}` : ''}{/if}</span>
            <button class="btn small ghost" onclick={() => (ask = call.outcome)}>Change</button>
          {:else}
            <span class="missing">{call.outcome === 'callback' && !call.callbackDate ? 'No reason or callback date yet' : 'No sub-outcome yet'}</span>
            <button class="btn small" onclick={() => (ask = call.outcome)}>Add why</button>
          {/if}
        </p>
      {/if}
    </section>

    <section>
      <h3>Who booked it</h3>
      <div class="bb">
        <div class="seg" role="group" aria-label="Who booked it">
          {#each BOOKED as [k, l]}
            <button class:on={call.bookedBy === k} onclick={() => setBookedBy(k)} disabled={saving} aria-pressed={call.bookedBy === k}>{l}</button>
          {/each}
        </div>
        {#if call.bookedByGuess}
          <span class="faint small">Guessed{call.bookedBy === 'me' ? ', it matches a lead you booked' : ''}. Pick one to set it.</span>
        {:else}
          <button class="btn small ghost" onclick={() => setBookedBy('')} disabled={saving}>Let Closer Desk guess</button>
        {/if}
      </div>
    </section>

    {#key call.id + call.start}<BookingPanel {call} {tz} />{/key}

    <section class="grid2">
      <label class="field">Cash collected (AUD)
        <input type="number" min="0" step="1" inputmode="decimal" bind:value={cash} placeholder="0" />
      </label>
    </section>

    {#if offers.length > 1}
      <section>
        <label class="field">Offer
          <select value={call.offerId} onchange={moveTo} disabled={saving}>
            {#each offers as o (o.id)}<option value={o.id}>{o.name}{o.industry ? ` (${o.industry})` : ''}</option>{/each}
          </select>
        </label>
      </section>
    {/if}

    <section>
      <label class="field">Notes
        <textarea bind:value={notes} placeholder="Objections, budget, next step"></textarea>
      </label>
    </section>

    {#if call.review}
      <section>
        <h3>Call review</h3>
        {#key call.id}<CallReview review={call.review} />{/key}
      </section>
    {/if}

    <CallFiles {call} />

    <section class="fathom">
      <h3><Icon name="record" size={17} /> Fathom recording</h3>
      {#if call.fathom?.id}
        <div class="rec">
          <div class="rec-head">
            <strong>{call.fathom.title}</strong>
            <div class="rec-actions">
              <a class="btn small" href={call.fathom.url} target="_blank" rel="noopener"><Icon name="external" size={14} />Watch</a>
              <button class="btn small ghost" onclick={unlink}>Unlink</button>
            </div>
          </div>
          {#if call.fathom.summary}
            <div class="summary">{@html md(call.fathom.summary)}</div>
          {:else}
            <p class="faint">No summary yet. Fathom adds it a few minutes after the call ends.</p>
          {/if}
          {#if call.fathom.actionItems?.length}
            <h4>Action items</h4>
            <ul>{#each call.fathom.actionItems as a}<li>{a}</li>{/each}</ul>
          {/if}
        </div>
      {:else}
        {#if call.fathom?.url}
          <p><a href={call.fathom.url} target="_blank" rel="noopener">Open saved recording link</a></p>
        {/if}
        {#if recordings.length}
          <div class="linkrow">
            <label class="field grow">Pick from recent recordings
              <select bind:value={pickRec}>
                <option value="">Choose a recording</option>
                {#each recordings as r}<option value={r.id}>{r.title} ({dayLabel(dayKey(r.start, tz))})</option>{/each}
              </select>
            </label>
            <button class="btn" onclick={linkRec} disabled={!pickRec}>Link</button>
          </div>
        {/if}
        <label class="field">Or paste a Fathom link
          <input type="url" bind:value={fathomUrl} placeholder="https://fathom.video/calls/…" />
        </label>
      {/if}
    </section>
  </div>

  <footer>
    <button class="btn primary" onclick={saveDetails} disabled={saving}><Icon name="check" size={16} />Save call</button>
  </footer>
</div>

<style>
  .bb {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 12px;
    align-items: center;
  }
  .seg {
    display: inline-flex;
    padding: 3px;
    gap: 3px;
    border-radius: 12px;
    border: 1px solid var(--line);
    background: var(--raised, #fff);
  }
  .seg button {
    height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: 9px;
    background: none;
    color: var(--ink-2, var(--ink));
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
  .seg button.on {
    background: var(--ink);
    color: var(--chalk, #fff);
  }
  .small {
    font-size: 12.5px;
  }
  .missing {
    color: var(--red);
  }
  .cbline {
    margin: 8px 0 0;
    display: flex;
    gap: 8px;
    align-items: center;
    font-weight: 600;
  }
  .scrim {
    position: fixed;
    inset: 0;
    background: color-mix(in srgb, var(--ink) 35%, transparent);
    z-index: 40;
  }
  .drawer {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(640px, 100vw);
    z-index: 41;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border-left: 1px solid var(--line-2);
    box-shadow: -20px 0 60px -30px rgba(0, 0, 0, 0.45);
  }
  header {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 24px 22px 16px;
    border-bottom: 1px solid var(--line-2);
  }
  .kind {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--blue);
  }
  h2 {
    font-size: 26px;
    margin: 4px 0 6px;
    font-variation-settings: 'wdth' 115;
    font-weight: 800;
  }
  .when {
    margin: 0;
    font-size: 14px;
  }
  .body {
    flex: 1;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 18px 22px;
    display: grid;
    gap: 22px;
    align-content: start;
  }
  /* nothing inside may push the panel wider than itself */
  .body > :global(*) {
    min-width: 0;
    max-width: 100%;
  }
  .body :global(select),
  .body :global(input),
  .body :global(textarea) {
    max-width: 100%;
  }
  section h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
    font-size: 14px;
  }
  .contact {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .contact .btn {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .grid2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .fathom {
    display: grid;
    gap: 12px;
  }
  .rec {
    border: 1px solid var(--line-2);
    border-radius: 12px;
    background: var(--raised);
    padding: 14px;
  }
  .rec-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 10px;
    align-items: center;
    margin-bottom: 8px;
  }
  .rec-actions {
    display: flex;
    gap: 6px;
  }
  .summary {
    font-size: 14px;
    line-height: 1.55;
    color: var(--ink-2);
  }
  .summary :global(h4),
  .rec h4 {
    margin: 14px 0 4px;
    font-size: 13.5px;
    color: var(--ink);
  }
  .summary :global(p) {
    margin: 0 0 8px;
  }
  .summary :global(ul),
  .rec ul {
    margin: 0 0 8px;
    padding-left: 18px;
    font-size: 14px;
  }
  .summary :global(a) {
    color: inherit;
    text-decoration-color: var(--line);
    text-underline-offset: 3px;
  }
  .summary :global(a:hover) {
    color: var(--blue);
    text-decoration-color: currentColor;
  }
  .linkrow {
    display: flex;
    gap: 8px;
    align-items: end;
  }
  .grow {
    flex: 1;
  }
  footer {
    padding: 14px 22px calc(14px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--line-2);
    display: flex;
    justify-content: flex-end;
  }
</style>
