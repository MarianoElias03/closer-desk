<script>
  import { openCall } from '$lib/callPicker.svelte.js';
  import { goto } from '$app/navigation';
  import { PHASES, TOOLBOX, ALL, averages, tone } from '$lib/closerFlow.js';
  import { CALL_OUTCOMES } from '$lib/stats.js';
  import { dayLabel } from '$lib/fmt.js';
  import { dayKey } from '$lib/time.js';

  let { data } = $props();
  const avg = $derived(averages(data.reviews));
  const scored = $derived(PHASES.filter((p) => avg[p.key] != null));
  const weakest = $derived(scored.length ? scored.reduce((a, b) => (avg[b.key] < avg[a.key] ? b : a)) : null);
  const strongest = $derived(scored.length ? scored.reduce((a, b) => (avg[b.key] > avg[a.key] ? b : a)) : null);
  const steps = $derived(Object.fromEntries((data.flow?.phases || []).map((p) => [p.key, p])));
  const oLabel = (o) => CALL_OUTCOMES.find((x) => x.key === o)?.label || o;
  const day = (iso) => dayLabel(dayKey(iso, data.tz), { day: 'numeric', month: 'short' });
  const open = (id) => openCall({ id });
</script>

<svelte:head><title>Closer flow · Closer Desk</title></svelte:head>

<header class="top">
  <h1>Closer flow</h1>
  <p class="muted">How your closing calls score against your flow, phase by phase, with the steps of each phase and your toolbox to refer to.</p>
</header>

<section class="panel">
  <div class="head">
    <h2>How your calls score</h2>
    <p class="faint">
      {#if data.reviews.length}Average of {data.reviews.length} reviewed call{data.reviews.length === 1 ? '' : 's'}, each phase out of 10.{#if weakest && strongest && weakest !== strongest} Strongest: <b>{strongest.label}</b>. Work on: <b>{weakest.label}</b>.{/if}
      {:else}No calls reviewed yet. A reviewed call shows its scores here and in its call panel.{/if}
    </p>
  </div>
  {#if data.reviews.length}
    <ul class="avgs">
      {#each ALL as p (p.key)}
        {#if avg[p.key] != null}
          <li class:weak={weakest?.key === p.key} class:tb={p.key === TOOLBOX.key}>
            <span class="lbl">{p.label}</span>
            <span class="bar t-{tone(avg[p.key])}"><span style="width:{avg[p.key] * 10}%"></span></span>
            <span class="sc">{avg[p.key]}</span>
          </li>
        {/if}
      {/each}
    </ul>
  {/if}
</section>

{#if data.reviews.length}
  <section class="panel">
    <div class="head">
      <h2>Reviewed calls</h2>
      <p class="faint">Open one to see the note behind each score.</p>
    </div>
    <div class="tablewrap">
      <table>
        <thead>
          <tr>
            <th>Call</th>
            {#each PHASES as p}<th class="num" title={p.label}>{p.label.split(' ')[0]}</th>{/each}
            <th class="num">Overall</th>
            <th class="num" title="Toolbox">Tools</th>
          </tr>
        </thead>
        <tbody>
          {#each data.reviews as r (r.id)}
            <tr onclick={() => open(r.id)}>
              <td class="who">
                <a href="/calls/{encodeURIComponent(r.id)}" onclick={(e) => (e.stopPropagation(), e.preventDefault(), open(r.id))}>{r.prospect}</a>
                <span class="faint small">{day(r.start)} · {oLabel(r.outcome)}{r.subOutcome ? `: ${r.subOutcome}` : ''}</span>
              </td>
              {#each PHASES as p}
                {@const s = r.scores[p.key]}
                <td class="num"><span class="chip t-{tone(s)}">{s ?? '–'}</span></td>
              {/each}
              <td class="num"><b>{r.overall ?? '–'}</b></td>
              <td class="num"><span class="chip t-{tone(r.scores.toolbox)}">{r.scores.toolbox ?? '–'}</span></td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
{/if}

<section class="panel">
  <div class="head">
    <h2>The flow</h2>
    <p class="faint">{data.flow?.phases?.length ? 'The steps of each phase, in order.' : 'No flow saved yet.'}</p>
  </div>
  {#if data.flow?.phases?.length}
    <div class="phases">
      {#each PHASES as p, i (p.key)}
        {#if steps[p.key]}
          <article class="phase">
            <h3><span class="n">{i + 1}</span>{p.label}{#if avg[p.key] != null}<span class="chip t-{tone(avg[p.key])}">{avg[p.key]}</span>{/if}</h3>
            {#if steps[p.key].goal}<p class="goal">{steps[p.key].goal}</p>{/if}
            <ol>{#each steps[p.key].steps as s}<li>{s}</li>{/each}</ol>
          </article>
        {/if}
      {/each}
    </div>
  {/if}
</section>

{#if data.flow?.toolbox?.length}
  <section class="panel">
    <div class="head">
      <h2>Your toolbox</h2>
      <p class="faint">Openers, analogies and wording to keep the conversation moving.</p>
    </div>
    <div class="tools">
      {#each data.flow.toolbox as sec}
        <details>
          <summary>{sec.title} <span class="faint small">{sec.items.length}</span></summary>
          <ul>
            {#each sec.items as it}
              <li>
                {#if it.title}<strong>{it.title}</strong>{/if}
                {#if it.text}<p>{it.text}</p>{/if}
                {#if it.note}<p class="tnote">{it.note}</p>{/if}
              </li>
            {/each}
          </ul>
        </details>
      {/each}
    </div>
  </section>
{/if}

<style>
  .top {
    margin-bottom: 18px;
  }
  .top p {
    margin: 8px 0 0;
    max-width: 62ch;
  }
  .panel {
    padding: 22px;
    margin-bottom: 18px;
  }
  .head h2 {
    margin: 0;
  }
  .head p {
    margin: 4px 0 14px;
  }
  .avgs {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
    max-width: 640px;
  }
  .avgs li {
    display: grid;
    grid-template-columns: 10.5em 1fr 2.4em;
    gap: 12px;
    align-items: center;
    padding: 3px 6px;
    border-radius: 8px;
  }
  .avgs li.weak {
    background: var(--red-soft);
  }
  .avgs li.tb {
    margin-top: 6px;
    border-top: 1px dashed var(--line-2);
    padding-top: 9px;
  }
  .lbl {
    font-weight: 600;
    font-size: 14px;
  }
  .bar {
    height: 10px;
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
    font-weight: 750;
    font-variant-numeric: tabular-nums;
  }
  .tablewrap {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }
  th {
    text-align: left;
    font-size: 12px;
    font-weight: 700;
    padding: 6px 8px;
    border-bottom: 1px solid var(--line-2);
    white-space: nowrap;
  }
  td {
    padding: 8px;
    border-bottom: 1px solid var(--line-2);
  }
  tbody tr {
    cursor: pointer;
  }
  tbody tr:hover {
    background: var(--line-1, rgba(0, 0, 0, 0.03));
  }
  .num {
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .who {
    display: grid;
    gap: 2px;
    min-width: 11em;
  }
  .who a {
    font-weight: 700;
    color: inherit;
  }
  .small {
    font-size: 12.5px;
  }
  .chip {
    display: inline-block;
    min-width: 2.1em;
    padding: 2px 6px;
    border-radius: 999px;
    background: var(--tone-soft, var(--line-2));
    font-weight: 700;
    font-size: 13px;
  }
  .phases {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 14px;
  }
  .phase {
    padding: 14px 16px;
    border-radius: 12px;
    border: 1px solid var(--line-2);
    background: var(--raised, #fff);
  }
  .phase h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 6px;
    font-size: 15.5px;
  }
  .phase h3 .chip {
    margin-left: auto;
  }
  .n {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--line-2);
    font-size: 12px;
  }
  .goal {
    margin: 0 0 8px;
    font-size: 13.5px;
    font-style: italic;
  }
  ol {
    margin: 0;
    padding-left: 20px;
    display: grid;
    gap: 5px;
    font-size: 13.5px;
    line-height: 1.45;
  }
  .tools {
    display: grid;
    gap: 8px;
  }
  details {
    border: 1px solid var(--line-2);
    border-radius: 12px;
    padding: 10px 14px;
  }
  summary {
    cursor: pointer;
    font-weight: 700;
  }
  details ul {
    list-style: none;
    margin: 10px 0 0;
    padding: 0;
    display: grid;
    gap: 10px;
  }
  details li p {
    margin: 3px 0 0;
    font-size: 13.5px;
    line-height: 1.5;
    white-space: pre-wrap;
  }
  .tnote {
    font-style: italic;
    opacity: 0.8;
  }
  @media (max-width: 560px) {
    .panel {
      padding: 16px;
    }
    .avgs li {
      grid-template-columns: 8.5em 1fr 2.2em;
      gap: 8px;
    }
  }
</style>
