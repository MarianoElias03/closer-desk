<script>
  import PeriodSwitch from '$lib/components/PeriodSwitch.svelte';
  import { chartRows, change } from '$lib/period.js';
  import Stat from '$lib/components/Stat.svelte';
  import DayChart from '$lib/components/DayChart.svelte';
  import CallsBoard from '$lib/components/CallsBoard.svelte';
  import DaysWorked from '$lib/components/DaysWorked.svelte';
  import ReasonReport from '$lib/components/ReasonReport.svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { CLOSE_OUTCOMES, closeSummary, closeCalls } from '$lib/stats.js';
  import { pct, num, money } from '$lib/fmt.js';
  import { monthBounds, addDays } from '$lib/time.js';

  let { data } = $props();
  const FIELDS = [...CLOSE_OUTCOMES, { key: 'cash', short: 'Cash collected', label: 'Cash collected', tone: 'green', money: true }];
  const KEYS = FIELDS.map((f) => f.key);

  const rows = $derived(chartRows(data.period, data.days, KEYS));

  const s = $derived(closeSummary(data.days, data.meta.close));
  const p = $derived(closeSummary(data.prevDays, data.prevMeta.close));
  // each number against the comparison period (when there is one)
  const words = $derived(data.period.cmp?.words);
  const vs = (k, as) => change(s[k], p[k], words, as, (n) => money(n));
  const perDay = $derived(data.period.kind !== 'day');

  const chartFields = CLOSE_OUTCOMES;

  // click a reason: the call list below shows those calls
  function showReason(outcome, sub) {
    const u = new URL(page.url);
    u.searchParams.set('f', 'past');
    u.searchParams.set('o', outcome);
    u.searchParams.set('r', sub || '-');
    goto(u, { replaceState: true, noScroll: true, keepFocus: true }).then(() => document.getElementById('calls')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }
</script>

<svelte:head><title>Closing · Closer Desk</title></svelte:head>

<header class="top">
  <div>
    <h1>Closing</h1>
    <p class="muted">Your closing numbers and every sales call. Log an outcome on a call and that day's numbers update on their own.</p>
  </div>
</header>
<div class="pick"><PeriodSwitch period={data.period} base="/reporting/closing" today={data.today} /></div>

<section class="panel board">
  <div class="kpis">
    <Stat size="lg" label="Cash collected" value={s.cash} format={(n) => money(n)} tone="green" hint={vs('cash', 'money')} />
    <Stat size="lg" label="Closed deals" value={s.closed} tone="green" hint={vs('closed')} />
    <Stat size="lg" label="Conversion" value={s.conversion} format={(n) => pct(n, 2)} hint={vs('conversion', 'rate')} />
    <Stat size="lg" label="No-show rate" value={s.noShowRate} format={(n) => pct(n, 2)} tone="iron" hint={vs('noShowRate', 'rate')} />
  </div>
  <div class="kpis small">
    <Stat size="sm" label="Calls" value={s.calls} hint={vs('calls')} />
    <Stat size="sm" label="Close rate on calls that showed" value={s.closeRateOnShows} format={(n) => pct(n, 1)} hint={vs('closeRateOnShows', 'rate')} />
    {#if perDay}
      <Stat size="sm" label="Cash per day" value={s.cashPerDay} format={(n) => money(n, true)} />
      <Stat size="sm" label="Sales per day" value={s.salesPerDay} format={(n) => num(n, 2)} />
    {/if}
  </div>
  {#if data.period.month}<DaysWorked month={data.period.month} kind="close" override={data.meta.close} active={s.activeDays} />{:else if perDay}<p class="faint small dw">Per-day figures use {s.activeDays} day{s.activeDays === 1 ? '' : 's'} worked (days with something logged).</p>{/if}
</section>

{#if data.period.kind !== 'day'}
<section class="panel chart">
  <div class="head">
    <h2>Calls by {data.period.kind === 'year' ? 'month' : 'day'}</h2>
  </div>
  <DayChart days={rows} fields={chartFields} today={data.today} unit="calls" />
  <div class="legend">
    {#each chartFields as o}<span class="t-{o.tone}"><i></i>{o.label}</span>{/each}
  </div>
</section>
{/if}

<section class="panel">
  <div class="head">
    <h2>Why calls ended this way</h2>
    <p class="faint">Logged outcomes and their reasons for {data.period.label.toLowerCase().startsWith('this') || data.period.label === 'Today' || data.period.label === 'Yesterday' ? data.period.label.toLowerCase() : data.period.label}. Click one to see the calls.</p>
  </div>
  <ReasonReport report={data.reasonReport} onpick={showReason} />
</section>

<div id="calls"><CallsBoard {data} /></div>

<style>
  .pick {
    margin: -10px 0 18px;
  }
  .dw {
    margin: 0;
    font-size: 13px;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: end;
    gap: 16px;
    margin-bottom: 22px;
  }
  .top p {
    margin: 8px 0 0;
    max-width: 60ch;
  }
  .panel {
    padding: 22px;
    margin-bottom: 18px;
  }
  .board {
    display: grid;
    gap: 22px;
  }
  .kpis {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 18px 28px;
  }
  .kpis.small {
    padding-top: 18px;
    border-top: 1px solid var(--line-2);
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: 18px;
  }
  .head p {
    margin: 0;
    font-size: 13px;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    margin-top: 14px;
    font-size: 12.5px;
    color: var(--ink-2);
  }
  .legend i {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 2px;
    background: var(--tone);
    margin-right: 6px;
  }
  .cal {
    display: inline-flex;
    gap: 10px;
    align-items: center;
    font-size: 12.5px;
  }
  @media (max-width: 760px) {
    .kpis {
      grid-template-columns: repeat(2, 1fr);
    }
    .panel {
      padding: 16px;
    }
  }
</style>
