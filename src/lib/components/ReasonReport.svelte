<script>
  // Why the month's closing calls ended the way they did: each outcome split by its sub-outcome.
  // Click a reason to see those calls in the list below.
  import { CALL_OUTCOMES } from '$lib/stats.js';

  let { report = [], onpick = () => {} } = $props();
  const ORDER = ['closed', 'not_interested', 'callback', 'no_show', 'unqualified'];
  const rows = $derived(
    ORDER.map((k) => report.find((r) => r.outcome === k))
      .filter(Boolean)
      .map((r) => ({ ...r, o: CALL_OUTCOMES.find((x) => x.key === r.outcome) }))
  );
  const pct = (n, of) => Math.round((n / of) * 100);
</script>

{#if rows.length}
  <div class="grid">
    {#each rows as r (r.outcome)}
      <div class="out t-{r.o.tone}">
        <h3><i></i>{r.o.label}<span class="num faint">{r.n}</span></h3>
        {#each r.subs as s}
          <button class="sub" class:none={!s.sub} onclick={() => onpick(r.outcome, s.sub)} title={s.sub ? `Show the ${r.o.label.toLowerCase()} calls: ${s.sub}` : 'Show the ones with no reason yet'}>
            <span class="lbl">{s.sub || 'No reason logged'}</span>
            <span class="num n">{s.n}<span class="faint">&nbsp;·&nbsp;{pct(s.n, r.n)}%</span></span>
            <span class="bar"><span style:width="{pct(s.n, r.n)}%"></span></span>
          </button>
        {/each}
      </div>
    {/each}
  </div>
{:else}
  <p class="faint">No outcomes logged this month yet.</p>
{/if}

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 14px 22px;
  }
  .out {
    display: grid;
    gap: 2px;
    align-content: start;
  }
  h3 {
    display: flex;
    gap: 8px;
    align-items: center;
    margin: 0 0 6px;
    font-size: 14px;
  }
  h3 .num {
    margin-left: auto;
    font-size: 13px;
  }
  i {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--tone);
  }
  .sub {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 3px 10px;
    padding: 6px 8px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--ink);
    font: inherit;
    font-size: 13px;
    text-align: left;
    cursor: pointer;
  }
  .sub:hover {
    background: color-mix(in srgb, var(--tone) 10%, transparent);
  }
  .lbl {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .none .lbl {
    color: var(--ink-3);
    font-style: italic;
  }
  .n {
    font-weight: 700;
    font-size: 12.5px;
  }
  .bar {
    grid-column: 1 / -1;
    height: 5px;
    border-radius: 3px;
    background: var(--line-2, var(--line));
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--tone);
    border-radius: 3px;
  }
  .none .bar span {
    opacity: 0.35;
  }
</style>
