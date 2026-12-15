<script>
  // A call scored against your closer flow: overall, each phase out of 10 with its note, what went
  // well and what to fix. Text is shown as plain text.
  import { ALL, overall, tone } from '$lib/closerFlow.js';
  import { relative } from '$lib/fmt.js';

  // review: { scores, notes, summary, wins, fixes, reviewer, reviewedAt }
  // flowLink: link to your Closer flow (not for people outside your account)
  let { review, flowLink = true } = $props();
  const total = $derived(overall(review.scores));
  let open = $state(null); // the phase whose note is showing
</script>

<div class="rv">
  <div class="top">
    {#if total != null}<span class="total t-{tone(total)}"><b>{total}</b>/10 overall</span>{/if}
    <span class="faint small">Reviewed {relative(review.reviewedAt)}{review.reviewer ? ` by ${review.reviewer}` : ''}{#if flowLink} · <a href="/reporting/flow">Closer flow</a>{/if}</span>
  </div>
  {#if review.summary}<p class="sum">{review.summary}</p>{/if}

  <ul class="phases">
    {#each ALL.filter((p) => review.scores[p.key] != null) as p (p.key)}
      {@const s = review.scores[p.key]}
      {@const note = review.notes?.[p.key]}
      <li class:tb={p.key === 'toolbox'}>
        <button class="ph" onclick={() => (open = open === p.key ? null : p.key)} disabled={!note} aria-expanded={open === p.key}>
          <span class="lbl">{p.label}</span>
          <span class="bar t-{tone(s)}"><span style="width:{s * 10}%"></span></span>
          <span class="sc">{s}</span>
        </button>
        {#if note && open === p.key}<p class="note">{note}</p>{/if}
      </li>
    {/each}
  </ul>
  <p class="faint small hint">Tap a phase to see why it got that score.</p>

  {#if review.wins?.length || review.fixes?.length}
    <div class="lists">
      {#if review.wins?.length}
        <div><h4>Went well</h4><ul>{#each review.wins as w}<li>{w}</li>{/each}</ul></div>
      {/if}
      {#if review.fixes?.length}
        <div><h4>Fix next time</h4><ul>{#each review.fixes as f}<li>{f}</li>{/each}</ul></div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .rv {
    display: grid;
    gap: 10px;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 12px;
    align-items: center;
  }
  .total {
    padding: 3px 10px;
    border-radius: 999px;
    background: var(--tone-soft);
    font-size: 13px;
    font-weight: 600;
  }
  .total b {
    font-size: 15px;
  }
  .small {
    font-size: 12.5px;
  }
  .sum {
    margin: 0;
    font-size: 14px;
    line-height: 1.5;
  }
  .phases {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 2px;
  }
  .phases li.tb {
    margin-top: 6px;
    padding-top: 6px;
    border-top: 1px dashed var(--line-2);
  }
  .ph {
    display: grid;
    grid-template-columns: 9.5em 1fr 2.2em;
    gap: 10px;
    align-items: center;
    width: 100%;
    padding: 5px 4px;
    border: 0;
    border-radius: 8px;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .ph:disabled {
    cursor: default;
  }
  .ph:not(:disabled):hover {
    background: var(--line-1, rgba(0, 0, 0, 0.04));
  }
  .lbl {
    font-size: 13.5px;
    font-weight: 600;
  }
  .bar {
    height: 8px;
    border-radius: 99px;
    background: var(--line-2);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    border-radius: 99px;
    background: var(--tone);
  }
  .sc {
    text-align: right;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .note {
    margin: 2px 4px 8px;
    font-size: 13.5px;
    line-height: 1.5;
    white-space: pre-wrap;
  }
  .hint {
    margin: 0;
  }
  .lists {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  h4 {
    margin: 0 0 4px;
    font-size: 13px;
  }
  .lists ul {
    margin: 0;
    padding-left: 18px;
    font-size: 13.5px;
    line-height: 1.45;
    display: grid;
    gap: 4px;
  }
  @media (max-width: 560px) {
    .lists {
      grid-template-columns: 1fr;
    }
    .ph {
      grid-template-columns: 8em 1fr 2em;
    }
  }
</style>
