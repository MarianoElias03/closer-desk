<script>
  // A call in a lead's history, on its own page: what happened, its recordings with transcripts, and
  // whether it was a dialling or a closing call. Closing calls can be reviewed against your closer flow.
  import { invalidateAll } from '$app/navigation';
  import Icon from '$lib/components/Icon.svelte';
  import RecordingPlayer from '$lib/components/RecordingPlayer.svelte';
  import CallReview from '$lib/components/CallReview.svelte';
  import GuestReviewForm from '$lib/components/GuestReviewForm.svelte';
  import CallTypeSwitch from '$lib/components/CallTypeSwitch.svelte';
  import { entryLabel, whenLabel } from '$lib/leads.js';
  import { ask } from '$lib/confirm.svelte.js';
  import { toast } from '$lib/toast.svelte.js';
  import { page } from '$app/state';

  let { data } = $props();
  const c = $derived(data.call);
  const base = $derived(`/api/leads/${data.lead.id}/dials/${c.id}`);
  let reviewing = $state(false);
  let busy = $state(false);

  // while a transcript is being made, check back now and then
  const waiting = $derived(data.files.some((f) => ['queued', 'working'].includes(f.transcript.status)));
  $effect(() => {
    if (!waiting) return;
    const t = setInterval(() => invalidateAll(), 8000);
    return () => clearInterval(t);
  });

  async function setType(type) {
    const r = await fetch(`${base}/type`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type }) });
    if (!r.ok) return toast('Could not change it', 'error');
    toast(type === 'closing' ? 'Marked as a closing call' : 'Marked as a dialling call');
    await invalidateAll();
  }
  async function saveReview(body) {
    const r = await fetch(`${base}/review`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scores: body.scores, notes: body.notes, summary: body.summary, reviewer: body.name }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      toast(j.message || 'Could not save the review', 'error');
      return false;
    }
    toast('Review saved');
    reviewing = false;
    await invalidateAll();
    return true;
  }
  async function dropReview() {
    if (!(await ask('Delete your review of this call?'))) return;
    await fetch(`${base}/review`, { method: 'DELETE' });
    await invalidateAll();
  }
  async function transcribe(f) {
    const r = await fetch(f.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'transcribe' }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.message || 'Could not start the transcript', 'error');
    invalidateAll();
  }
  async function upload(f) {
    if (!f || busy) return;
    busy = true;
    try {
      const r = await fetch(`${base}/files`, { method: 'POST', headers: { 'content-type': f.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(f.name) }, body: f });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not upload the recording');
      toast('Recording added');
      await invalidateAll();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      busy = false;
    }
  }
  // no file-type filter: some file pickers (KDE's) hide .wav files behind one. The server checks it's audio or video.
  function attach() {
    const i = document.createElement('input');
    i.type = 'file';
    i.onchange = () => upload(i.files?.[0]);
    i.click();
  }
  // drop a recording anywhere on the page (from your file manager or Chrome's downloads)
  let dragging = $state(false);
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  function onenter(e) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    dragging = true;
  }
  function onover(e) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }
  function onleave(e) {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) dragging = false;
  }
  function ondrop(e) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    dragging = false;
    upload(e.dataTransfer.files?.[0]);
  }
</script>

<svelte:head><title>{data.lead.name}, call · Closer Desk</title></svelte:head>
<svelte:window ondragenter={onenter} ondragover={onover} ondragleave={onleave} ondrop={ondrop} />
{#if dragging}<div class="dropall" aria-hidden="true"><span><Icon name="upload" size={22} />Drop the recording to attach it</span></div>{/if}

<p class="back"><a href="/leads/{data.lead.id}">{data.lead.name}</a></p>
<header class="top">
  <span class="kind">{c.type === 'closing' ? 'Closing call' : 'Dialling call'}</span>
  <h1>{data.lead.name}</h1>
  <p class="muted">{c.dated ? whenLabel(c.at, data.tz) : 'Date not recorded'} · <b>{c.label && c.dated ? c.label : entryLabel(c.outcome, c.channel)}</b>{#if c.reason}<span class="faint"> · {c.reason}</span>{/if}</p>
</header>

<section class="panel">
  <CallTypeSwitch type={c.type} onchange={setType} />
</section>

<section class="panel">
  <div class="head">
    <h2>Recording{data.files.length > 1 ? 's' : ''}</h2>
    <button class="btn small" disabled={busy} onclick={attach}><Icon name="upload" size={14} />{busy ? 'Uploading' : 'Add a recording'}</button>
  </div>
  {#if data.files.length}
    {#each data.files.filter((f) => f.kind !== 'file') as f (f.id)}
      <div class="player"><RecordingPlayer {f} transcripts={data.transcripts} ontranscribe={() => transcribe(f)} /></div>
    {/each}
  {:else}
    <button class="drop" onclick={attach} disabled={busy}>
      <Icon name="upload" size={16} />
      <span><strong>{busy ? 'Uploading…' : 'Attach a recording'}</strong> or drag it anywhere on this page</span>
      <span class="faint small">WAV, MP3, M4A, OGG, MP4, MOV and more, up to 2 GB</span>
    </button>
  {/if}
  {#if c.note}<h3>Note</h3><p class="note">{c.note}</p>{/if}
</section>

{#if c.type === 'closing'}
  <section class="panel">
    <div class="head">
      <h2>Call review</h2>
      {#if !reviewing}
        <span class="acts">
          {#if data.review}<button class="btn small ghost danger" onclick={dropReview}><Icon name="trash" size={14} />Delete</button>{/if}
          <button class="btn small primary" onclick={() => (reviewing = true)} disabled={!data.flow.length}><Icon name="chart" size={14} />{data.review ? 'Review again' : 'Review this call'}</button>
        </span>
      {/if}
    </div>
    {#if !data.flow.length}
      <p class="faint small">Set up your closer flow under Reporting, Closer flow, to score calls against it.</p>
    {:else if reviewing}
      <GuestReviewForm flow={data.flow} name={page.data.user?.profile?.name || page.data.user?.username || ''} onsave={saveReview} oncancel={() => (reviewing = false)} />
    {:else if data.review}
      <CallReview review={data.review} />
    {:else}
      <p class="faint">Score each part of the call against your closer flow, with a note on why.</p>
    {/if}
  </section>
{/if}

<style>
  .back {
    margin: 0 0 6px;
    font-size: 14px;
  }
  .back a::before {
    content: '← ';
  }
  .top {
    margin-bottom: 16px;
  }
  .kind {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--blue);
  }
  .top h1 {
    margin: 2px 0 0;
  }
  .top p {
    margin: 6px 0 0;
  }
  .panel {
    padding: 20px;
    margin-bottom: 16px;
    max-width: 900px;
    min-width: 0;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
  }
  .head h2 {
    margin: 0;
    font-size: 18px;
  }
  .acts {
    display: inline-flex;
    gap: 6px;
  }
  .player {
    margin-bottom: 12px;
    min-width: 0;
  }
  h3 {
    margin: 12px 0 4px;
    font-size: 14px;
  }
  .note {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .drop {
    width: 100%;
    display: grid;
    justify-items: center;
    gap: 4px;
    padding: 22px 14px;
    border: 2px dashed var(--line);
    border-radius: 12px;
    background: none;
    color: var(--ink-2);
    font: inherit;
    cursor: pointer;
    text-align: center;
  }
  .drop:hover {
    border-color: var(--ink-3);
  }
  .dropall {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--blue) 14%, transparent);
    border: 3px dashed var(--blue);
    pointer-events: none;
  }
  .dropall span {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 14px 20px;
    border-radius: 14px;
    background: var(--raised);
    font-weight: 700;
    box-shadow: 0 10px 30px -10px rgba(20, 30, 50, 0.4);
  }
</style>
