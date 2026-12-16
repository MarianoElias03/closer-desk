<script>
  import PeriodSwitch from '$lib/components/PeriodSwitch.svelte';
  import { chartRows, change } from '$lib/period.js';
  import Stat from '$lib/components/Stat.svelte';
  import DayChart from '$lib/components/DayChart.svelte';
  import DaysWorked from '$lib/components/DaysWorked.svelte';
  import { SDR_OUTCOMES, sdrSummary } from '$lib/stats.js';
  import { pct, num } from '$lib/fmt.js';
  import { monthBounds, addDays } from '$lib/time.js';

  let { data } = $props();

  const rows = $derived(chartRows(data.period, data.days, SDR_OUTCOMES.map((o) => o.key)));

  const s = $derived(sdrSummary(data.days, data.meta.sdr));
  const p = $derived(sdrSummary(data.prevDays, data.prevMeta.sdr));
  // each number against the comparison period (when there is one)
  const words = $derived(data.period.cmp?.words);
  const vs = (k, as) => change(s[k], p[k], words, as);
  const perDay = $derived(data.period.kind !== 'day');

</script>

<svelte:head><title>Dialling · Closer Desk</title></svelte:head>

<header class="top">
  <div>
    <h1>Dialling</h1>
    <p class="muted">Your dialling numbers by day. They add up from the outcomes you log on your leads and the dial pad on Today.</p>
  </div>
</header>
<div class="pick"><PeriodSwitch period={data.period} base="/reporting/dialling" today={data.today} /></div>

<section class="panel board">
  <div class="kpis">
    <Stat size="lg" label="Total leads dialled" value={s.total} hint={vs('total')} />
    <Stat size="lg" label="Pick-up rate" value={s.pickupRate} format={(n) => pct(n, 2)} hint={vs('pickupRate', 'rate')} />
    <Stat size="lg" label="Calls booked" value={s.booked} tone="blue" hint={vs('booked')} />
    <Stat size="lg" label="Booking rate per call" value={s.bookingRate} format={(n) => pct(n, 2)} hint={vs('bookingRate', 'rate')} />
  </div>
  <div class="kpis small">
    <Stat size="sm" label="Spoken with" value={s.spoken} hint={vs('spoken')} />
    <Stat size="sm" label="Bookings per lead spoken to" value={s.bookedPerSpoken} format={(n) => pct(n, 1)} hint={vs('bookedPerSpoken', 'rate')} />
    {#if perDay}
      <Stat size="sm" label="Bookings per day" value={s.bookingsPerDay} format={(n) => num(n, 2)} />
      <Stat size="sm" label="Dials per day" value={s.dialsPerDay} format={(n) => num(n, 1)} />
    {/if}
  </div>
  {#if data.period.month}<DaysWorked month={data.period.month} kind="sdr" override={data.meta.sdr} active={s.activeDays} />{:else if perDay}<p class="faint small dw">Per-day figures use {s.activeDays} day{s.activeDays === 1 ? '' : 's'} worked (days with something logged).</p>{/if}
</section>

{#if data.period.kind !== 'day'}
<section class="panel chart">
  <div class="head">
    <h2>Dials by {data.period.kind === 'year' ? 'month' : 'day'}</h2>
  </div>
  <DayChart days={rows} fields={SDR_OUTCOMES} today={data.today} unit="dials" />
  <div class="legend">
    {#each SDR_OUTCOMES as o}<span class="t-{o.tone}"><i></i>{o.label}</span>{/each}
  </div>
</section>
{/if}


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
  @media (max-width: 760px) {
    .kpis {
      grid-template-columns: repeat(2, 1fr);
    }
    .panel {
      padding: 16px;
    }
  }
</style>
