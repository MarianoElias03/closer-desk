<script>
  import { tick } from 'svelte';
  import PeriodSwitch from '$lib/components/PeriodSwitch.svelte';
  import { chartRows, change } from '$lib/period.js';
  import Stat from '$lib/components/Stat.svelte';
  import DayChart from '$lib/components/DayChart.svelte';
  import LogTable from '$lib/components/LogTable.svelte';
  import DaysWorked from '$lib/components/DaysWorked.svelte';
  import DmPad from '$lib/components/DmPad.svelte';
  import LeadList from '$lib/components/LeadList.svelte';
  import { DM_OUTCOMES, dmSummary } from '$lib/stats.js';
  import { pct, num } from '$lib/fmt.js';
  import { monthBounds, addDays } from '$lib/time.js';

  let { data } = $props();

  const rows = $derived(chartRows(data.period, data.days, DM_OUTCOMES.map((o) => o.key)));

  const s = $derived(dmSummary(data.days, data.meta.dm));
  const p = $derived(dmSummary(data.prevDays, data.prevMeta.dm));
  // each number against the comparison period (when there is one)
  const words = $derived(data.period.cmp?.words);
  const vs = (k, as) => change(s[k], p[k], words, as);

  const n = (v, k) => Number(v[k]) || 0;
  const computed = [
    {
      label: 'Conv. rate',
      fn: (v) => {
        const decided = n(v, 'converted') + n(v, 'not_converted');
        return decided ? pct(n(v, 'converted') / decided) : '';
      }
    }
  ];

  let highlight = $state(null);
  async function jump(date) {
    highlight = null;
    await tick();
    highlight = date;
    document.getElementById(`d-${date}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.querySelector(`#d-${date} input`)?.focus({ preventScroll: true });
  }
</script>

<svelte:head><title>DM Setting · Closer Desk</title></svelte:head>

<header class="top">
  <div>
    <h1>DM Setting</h1>
    <p class="muted">Every lead who messages in, saved by IG handle or name, and your daily numbers. Moving a lead along updates the day it happened.</p>
  </div>
</header>
<div class="pick"><PeriodSwitch period={data.period} base="/dm" today={data.today} /></div>

<div class="pad-slot"><DmPad today={data.today} day={data.dmToday} leads={data.leads} /></div>

<LeadList leads={data.leads} today={data.today} />

<section class="panel board">
  <div class="kpis">
    <Stat size="lg" label="Leads who contacted us" value={s.contacted} hint={vs('contacted')} />
    <Stat size="lg" label="Calls booked" value={s.booked} tone="blue" hint={vs('booked')} />
    <Stat size="lg" label="Booking rate" value={s.bookingRate} format={(n) => pct(n, 1)} hint={vs('bookingRate', 'rate')} />
    <Stat size="lg" label="Converted" value={s.converted} tone="green" hint={vs('converted')} />
  </div>
  <div class="kpis small">
    <Stat size="sm" label="Not converted" value={s.not_converted} tone="red" />
    <Stat size="sm" label="Conversion rate" value={s.conversionRate} format={(n) => pct(n, 1)} hint={vs('conversionRate', 'rate')} />
    <Stat size="sm" label="Converted per contact" value={s.convertedPerContact} format={(n) => pct(n, 1)} />
    <Stat size="sm" label="Contacts per day" value={s.contactsPerDay} format={(n) => num(n, 1)} />
  </div>
  <p class="faint note">Conversion rate counts only leads you've logged as converted or not converted.</p>
  {#if data.period.month}<DaysWorked month={data.period.month} kind="dm" override={data.meta.dm} active={s.activeDays} />{/if}
</section>

<section class="panel chart">
  <div class="head">
    <h2>Leads who contacted us, by day</h2>
    <p class="faint">Click a day to edit it</p>
  </div>
  <!-- The four columns overlap (booked leads also contacted us), so only contacts are stacked here. -->
  <DayChart days={rows} fields={DM_OUTCOMES.slice(0, 1)} today={data.today} onpick={jump} unit="leads" />
</section>

{#if data.period.kind !== 'year'}<LogTable {rows} fields={DM_OUTCOMES} {computed} endpoint="/api/dm" today={data.today} {highlight} />{/if}

<style>
  .pick {
    margin: -10px 0 18px;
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
  .pad-slot {
    margin-bottom: 18px;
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
  .note {
    margin: -10px 0 -12px;
    font-size: 12.5px;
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
  @media (max-width: 760px) {
    .kpis {
      grid-template-columns: repeat(2, 1fr);
    }
    .panel {
      padding: 16px;
    }
  }
</style>
