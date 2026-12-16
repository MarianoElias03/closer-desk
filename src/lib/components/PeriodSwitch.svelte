<script>
  // Pick the period a report shows (day, week, month, year), step back and forward, and what to compare
  // it with. period: from periodFrom() on the server; base: the page's address.
  import { goto } from '$app/navigation';
  import Icon from './Icon.svelte';
  import { KINDS, periodHref } from '$lib/period.js';

  // compare: false on pages that don't compare (the picker then has no Compare with)
  let { period, base, today, compare = true } = $props();
  const go = (p) => goto(periodHref(base, { kind: period.kind, anchor: period.anchor, vs: period.vs, ...p }), { noScroll: true, keepFocus: true });
  const NOUN = { day: 'day', week: 'week', month: 'month', year: 'year' };
</script>

<div class="ps">
  <div class="seg" role="radiogroup" aria-label="Period">
    {#each KINDS as [k, l] (k)}
      <button role="radio" aria-checked={period.kind === k} class:on={period.kind === k} onclick={() => go({ kind: k, anchor: today })}>{l}</button>
    {/each}
  </div>
  <div class="step">
    <a class="btn small ghost" href={periodHref(base, { ...period, anchor: period.prev })} aria-label="Previous {NOUN[period.kind]}" data-sveltekit-noscroll><Icon name="left" size={16} /></a>
    <span class="label">{period.label}</span>
    <a class="btn small ghost" href={periodHref(base, { ...period, anchor: period.next })} aria-label="Next {NOUN[period.kind]}" data-sveltekit-noscroll><Icon name="right" size={16} /></a>
  </div>
  {#if !period.isCurrent}<button class="btn small ghost now" onclick={() => go({ anchor: today })}>Back to {period.kind === 'day' ? 'today' : `this ${NOUN[period.kind]}`}</button>{/if}
  {#if compare}
  <label class="vs">
    <span>Compare with</span>
    <select value={period.vs} onchange={(e) => go({ vs: e.currentTarget.value })}>
      <option value="prev">{period.kind === 'day' ? 'The day before' : `Last ${NOUN[period.kind]}`}</option>
      <option value="year">{period.kind === 'year' ? 'The year before' : `This ${NOUN[period.kind]} last year`}</option>
      <option value="none">Nothing</option>
    </select>
  </label>
  {/if}
</div>
{#if period.cmp}<p class="cmp faint">Compared with {period.cmp.label}.</p>{/if}

<style>
  .ps {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
  }
  .seg,
  .step {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px;
    border-radius: 12px;
    background: var(--surface);
    border: 1px solid var(--line-2);
  }
  .seg button {
    border: 0;
    background: none;
    padding: 6px 11px;
    border-radius: 9px;
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-2);
    cursor: pointer;
  }
  .seg button.on {
    background: var(--ink);
    color: var(--chalk);
  }
  .label {
    min-width: 128px;
    text-align: center;
    font-weight: 700;
    font-size: 14px;
  }
  .vs {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }
  .vs select {
    height: 32px;
    padding: 0 8px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--raised);
    color: var(--ink);
    font: inherit;
    font-size: 13px;
  }
  .cmp {
    margin: 6px 0 0;
    font-size: 12.5px;
  }
</style>
