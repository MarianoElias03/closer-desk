<script>
  // A call as someone outside the account sees it (a share link, or a teammate reviewing it): the
  // recordings with their transcripts and notes, and the call review. Nothing to change except notes,
  // when onaddnote is given.
  import RecordingPlayer from './RecordingPlayer.svelte';
  import CallReview from './CallReview.svelte';
  import { CALL_OUTCOMES } from '$lib/stats.js';

  // call: { prospect, kind, start, end, outcome, subOutcome, review, closer, files }; notes: [{ fileId, at, ... }]
  let { call, notes = [], onaddnote = null, candelete = () => false, ondeletenote = () => {}, askName = false } = $props();
  const outcome = $derived(CALL_OUTCOMES.find((o) => o.key === call.outcome));
  // in the closer's timezone (the page is drawn on the server, so the viewer's own isn't known yet)
  const when = $derived(new Date(call.start).toLocaleString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: call.tz || 'UTC', timeZoneName: 'short' }));
  const mins = $derived(Math.max(1, Math.round((Date.parse(call.end) - Date.parse(call.start)) / 60000)));
  const loose = $derived(notes.filter((n) => n.fileId == null));
</script>

<header class="top">
  <span class="kind">{call.kind || 'Call'}{call.closer ? ` · ${call.closer}` : ''}</span>
  <h1>{call.prospect}</h1>
  <p class="muted">
    {when}, {mins} min
    {#if outcome && call.outcome !== 'pending'}<span class="chip t-{outcome.tone}">{outcome.label}{call.subOutcome ? `: ${call.subOutcome}` : ''}</span>{/if}
  </p>
</header>

{#if call.files.length}
  {#each call.files as f (f.id)}
    <section class="panel">
      {#if call.files.length > 1}<h2 class="fname">{f.name}</h2>{/if}
      <RecordingPlayer {f} notes={notes.filter((n) => n.fileId === f.id)} onaddnote={onaddnote && ((at, text, name) => onaddnote(f.id, at, text, name))} {candelete} {ondeletenote} {askName} />
    </section>
  {/each}
{:else}
  <section class="panel"><p class="faint">No recording on this call yet.</p></section>
{/if}

{#if loose.length}
  <section class="panel">
    <h2>Notes on the whole call</h2>
    <ul class="gnotes">
      {#each loose as n (n.id)}<li><b>{n.author}</b>{#if n.team}<span class="faint">&nbsp;· {n.team}</span>{/if}<p>{n.text}</p></li>{/each}
    </ul>
  </section>
{/if}

{#if call.review}
  <section class="panel">
    <h2>Call review</h2>
    <CallReview review={call.review} flowLink={false} />
  </section>
{/if}

<style>
  .top {
    margin-bottom: 18px;
  }
  .kind {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--blue);
  }
  h1 {
    margin: 2px 0 6px;
  }
  .top p {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .chip {
    font-size: 12.5px;
    font-weight: 700;
    padding: 2px 10px;
    border-radius: 99px;
    background: var(--iron-soft);
  }
  .t-green {
    background: var(--green-soft);
  }
  .t-red {
    background: var(--red-soft);
  }
  .t-yellow {
    background: var(--yellow-soft);
  }
  .t-slate {
    background: var(--slate-soft);
  }
  .panel {
    padding: 20px;
    margin-bottom: 18px;
    min-width: 0;
  }
  h2 {
    margin: 0 0 10px;
    font-size: 16px;
  }
  .fname {
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  .gnotes {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 6px;
  }
  .gnotes li {
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--yellow-soft);
    font-size: 13px;
  }
  .gnotes p {
    margin: 2px 0 0;
    font-size: 14px;
    white-space: pre-wrap;
  }
  @media (max-width: 560px) {
    .panel {
      padding: 16px;
    }
  }
</style>
