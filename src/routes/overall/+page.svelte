<script>
  import { stack } from '$lib/stack.js';
  import { invalidateAll } from '$app/navigation';
  import PeriodSwitch from '$lib/components/PeriodSwitch.svelte';
  import Stat from '$lib/components/Stat.svelte';
  import Icon from '$lib/components/Icon.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { pct, num, money, time, dayLabel } from '$lib/fmt.js';
  import { goto } from '$app/navigation';
  import { addDays, dayKey } from '$lib/time.js';

  let { data } = $props();
  let group = $state('offer');

  const t = $derived(data.total);
  const rows = $derived(group === 'offer' ? data.byOffer : data.byIndustry);
  const isAll = $derived(data.period === 'all');
  const spanLabel = $derived(isAll ? 'All time' : data.span.label);

  // each offer gets its own colour, here and on the calendar below
  const TONES = ['blue', 'green', 'yellow', 'red', 'slate', 'iron'];
  const toneOf = (id) => TONES[(Math.abs(Number(id)) + TONES.length - 1) % TONES.length];
  const nameOf = (id) => data.briefs.find((b) => b.id === id)?.name || 'Offer';
  const tz = $derived(data.tz);
  const days = $derived(Array.from({ length: 7 }, (_, i) => addDays(data.week, i)));
  const byDay = $derived.by(() => {
    const m = Object.fromEntries(days.map((d) => [d, []]));
    for (const c of data.weekCalls) m[dayKey(c.start, tz)]?.push(c);
    return m;
  });
  const when = (iso) => {
    const d = dayKey(iso, tz);
    const lbl = d === data.today ? 'Today' : d === addDays(data.today, 1) ? 'Tomorrow' : dayLabel(d, { weekday: 'short', day: 'numeric', month: 'short' });
    return `${lbl}, ${time(iso, tz)}`;
  };
  // open a call (or an offer's page) inside its own offer, where it can be changed
  async function inOffer(id, href) {
    const res = await fetch(`/api/offers/${id}/open`, { method: 'POST' });
    if (!res.ok) return toast('Could not switch offer', 'error');
    await goto(href, { invalidateAll: true });
    toast(`Now on ${nameOf(id)}`);
  }

  async function openOffer(r) {
    const res = await fetch(`/api/offers/${r.id}/open`, { method: 'POST' });
    if (!res.ok) return toast('Could not switch offer', 'error');
    await goto('/dashboard', { invalidateAll: true });
    toast(`Now on ${r.name}`);
  }
</script>

<svelte:head><title>Overall · Closer Desk</title></svelte:head>

<header class="top">
  <div>
    <h1>Overall</h1>
    <p class="muted">Every offer added together, with your dialling and closing numbers split out per offer or per industry.</p>
  </div>
  <div class="period">
    {#if isAll}
      <a class="btn small" href="/overall" data-sveltekit-noscroll>Pick a period</a>
    {:else}
      <PeriodSwitch period={data.span} base="/overall" today={data.today} compare={false} />
      <a class="btn small ghost" href="/overall?m=all" data-sveltekit-noscroll>All time</a>
    {/if}
  </div>
</header>

<section class="briefs" aria-label="Each offer">
  {#each data.briefs as b (b.id)}
    <article class="panel brief t-{toneOf(b.id)}">
      <header>
        <h3>{b.name}</h3>
        <button class="btn small ghost" onclick={() => inOffer(b.id, '/dashboard')}>Open<Icon name="right" size={14} /></button>
      </header>
      <p class="faint small">{b.industry || 'No industry'} · {b.account || 'No email account'}{b.calendar ? '' : ' · personal calendar'}</p>
      <ul>
        {#if b.next}<li><Icon name="calendar" size={14} /><span>Next call: <strong>{b.next.prospect}</strong>, {when(b.next.start)}</span></li>{:else}<li class="faint"><Icon name="calendar" size={14} /><span>No calls booked</span></li>{/if}
        <li><Icon name="phone" size={14} /><span>{b.dialsToday} dials today · {b.toDial} to dial{#if b.callbacksDue} · <strong>{b.callbacksDue} callback{b.callbacksDue === 1 ? '' : 's'} due</strong>{/if}</span></li>
        <li><Icon name="list" size={14} /><span>{b.callsThisWeek} call{b.callsThisWeek === 1 ? '' : 's'} in the next 7 days · {b.leads} leads</span></li>
        {#if b.month}<li><Icon name="handshake" size={14} /><span>{spanLabel}: {b.month.sdr.booked} booked, {b.month.close.closed} closed, {money(b.month.close.cash)}</span></li>{/if}
      </ul>
    </article>
  {/each}
</section>

<div class="pair">
  <section class="panel side">
    <h2><span class="tag t-blue"><Icon name="phone" size={15} /></span>Dialling (SDR)</h2>
    <div class="kpis">
      <Stat size="lg" label="Dials" value={t.sdr.total} />
      <Stat size="lg" label="Booked" value={t.sdr.booked} tone="blue" />
    </div>
    <div class="kpis small">
      <Stat size="sm" label="Booking rate" value={t.sdr.bookingRate} format={(n) => pct(n, 1)} />
      <Stat size="sm" label="Pickup rate" value={t.sdr.pickupRate} format={(n) => pct(n, 1)} />
      <Stat size="sm" label="Dials per day" value={t.sdr.dialsPerDay} format={(n) => num(n, 1)} />
      <Stat size="sm" label="Days dialling" value={t.sdr.daysWorked} />
    </div>
  </section>

  <section class="panel side">
    <h2><span class="tag t-green"><Icon name="handshake" size={15} /></span>Closing</h2>
    <div class="kpis">
      <Stat size="lg" label="Cash collected" value={t.close.cash} format={(n) => money(n)} tone="green" />
      <Stat size="lg" label="Closed deals" value={t.close.closed} tone="green" />
    </div>
    <div class="kpis small">
      <Stat size="sm" label="Calls" value={t.close.calls} />
      <Stat size="sm" label="Conversion" value={t.close.conversion} format={(n) => pct(n, 1)} />
      <Stat size="sm" label="No-show rate" value={t.close.noShowRate} format={(n) => pct(n, 1)} />
      <Stat size="sm" label="Cash per call" value={t.close.cashPerCall} format={(n) => money(n)} />
    </div>
  </section>
</div>

<section class="panel breakdown">
  <div class="head">
    <h2>Breakdown</h2>
    <div class="seg" role="group" aria-label="Group by">
      <button class:on={group === 'offer'} onclick={() => (group = 'offer')}>By offer</button>
      <button class:on={group === 'industry'} onclick={() => (group = 'industry')}>By industry</button>
    </div>
  </div>

  {#if rows.length}
    <div class="scroll">
      <table use:stack>
        <thead>
          <tr class="groups">
            <th></th>
            <th colspan="4" class="g sdr">Dialling</th>
            <th colspan="5" class="g close">Closing</th>
          </tr>
          <tr>
            <th class="name">{group === 'offer' ? 'Offer' : 'Industry'}</th>
            <th class="sdr first">Dials</th>
            <th>Spoken</th>
            <th>Booked</th>
            <th>Book rate</th>
            <th class="close first">Calls</th>
            <th>Showed</th>
            <th>Closed</th>
            <th>Conv.</th>
            <th>Cash</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as r (r.key)}
            <tr>
              <td class="name">
                {#if group === 'offer'}
                  <button class="link" onclick={() => openOffer(r)} title="Open this offer">{r.name}</button>
                  <small>{r.industry || 'No industry'}{r.archived ? ' · archived' : ''}</small>
                {:else}
                  <strong>{r.name}</strong>
                  <small>{r.count} offer{r.count === 1 ? '' : 's'}: {r.offers.join(', ')}</small>
                {/if}
              </td>
              <td class="num first">{r.sdr.total}</td>
              <td class="num">{r.sdr.spoken}</td>
              <td class="num">{r.sdr.booked}</td>
              <td class="num">{pct(r.sdr.bookingRate, 1)}</td>
              <td class="num first">{r.close.calls}</td>
              <td class="num">{r.close.showed}</td>
              <td class="num">{r.close.closed}</td>
              <td class="num">{pct(r.close.conversion, 1)}</td>
              <td class="num cash">{money(r.close.cash)}</td>
            </tr>
          {/each}
        </tbody>
        <tfoot>
          <tr>
            <td class="name"><strong>All offers</strong></td>
            <td class="num first">{t.sdr.total}</td>
            <td class="num">{t.sdr.spoken}</td>
            <td class="num">{t.sdr.booked}</td>
            <td class="num">{pct(t.sdr.bookingRate, 1)}</td>
            <td class="num first">{t.close.calls}</td>
            <td class="num">{t.close.showed}</td>
            <td class="num">{t.close.closed}</td>
            <td class="num">{pct(t.close.conversion, 1)}</td>
            <td class="num cash">{money(t.close.cash)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    <p class="faint foot">Numbers come from the Dialling and Closing day rows of each offer. Click an offer to open it.</p>
  {:else}
    <p class="muted empty">Nothing logged {isAll ? 'yet' : `for ${spanLabel.toLowerCase().startsWith('this') || spanLabel === 'Today' || spanLabel === 'Yesterday' ? spanLabel.toLowerCase() : spanLabel}`}.</p>
  {/if}
</section>

<section class="panel allcal">
  <div class="head">
    <h2>Bookings, every offer</h2>
    <div class="nav">
      <a class="btn small" href="/overall?m={data.period}&w={addDays(data.week, -7)}" aria-label="Previous week" data-sveltekit-noscroll><Icon name="left" size={16} /></a>
      <a class="btn small" href="/overall?m={data.period}" data-sveltekit-noscroll>This week</a>
      <a class="btn small" href="/overall?m={data.period}&w={addDays(data.week, 7)}" aria-label="Next week" data-sveltekit-noscroll><Icon name="right" size={16} /></a>
    </div>
  </div>
  <div class="legend">{#each data.briefs as b (b.id)}<span class="t-{toneOf(b.id)}"><i></i>{b.name}</span>{/each}</div>
  <div class="wk">
    {#each days as d}
      <div class="dcol" class:today={d === data.today}>
        <div class="dh"><small>{dayLabel(d, { weekday: 'short' })}</small><b class="num">{Number(d.slice(8))}</b></div>
        {#each byDay[d] as c (c.id)}
          <button class="call t-{toneOf(c.offerId)}" onclick={() => inOffer(c.offerId, `/calendar?w=${data.week}`)} title="Open in {nameOf(c.offerId)} to change it">
            <span class="num">{time(c.start, tz)}</span>
            <b>{c.prospect}</b>
            <small>{nameOf(c.offerId)}</small>
          </button>
        {:else}
          <span class="none faint">-</span>
        {/each}
      </div>
    {/each}
  </div>
  <p class="faint foot">{data.weekCalls.length} booking{data.weekCalls.length === 1 ? '' : 's'} this week. Click one to open it in its offer, where you can move or change it.</p>
</section>

<style>
  .briefs {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 14px;
    margin-bottom: 18px;
  }
  .brief {
    padding: 16px 18px;
    border-top: 4px solid var(--tone);
    display: grid;
    gap: 6px;
    align-content: start;
  }
  .brief header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .brief h3 {
    margin: 0;
    font-size: 17px;
  }
  .brief .small {
    margin: 0;
    font-size: 12px;
    overflow-wrap: anywhere;
  }
  .brief ul {
    list-style: none;
    margin: 4px 0 0;
    padding: 0;
    display: grid;
    gap: 6px;
    font-size: 13.5px;
  }
  .brief li {
    display: grid;
    grid-template-columns: 14px 1fr;
    gap: 7px;
    align-items: start;
  }
  .brief li :global(svg) {
    flex: none;
    transform: translateY(2px);
    color: var(--ink-3);
  }
  .allcal {
    margin-top: 18px;
    padding: 18px;
    display: grid;
    gap: 12px;
  }
  .allcal .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }
  .allcal h2 {
    margin: 0;
  }
  .allcal .nav {
    display: flex;
    gap: 6px;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    font-size: 12.5px;
  }
  .legend span {
    display: inline-flex;
    gap: 6px;
    align-items: center;
  }
  .legend i {
    width: 10px;
    height: 10px;
    border-radius: 3px;
    background: var(--tone);
  }
  .wk {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 8px;
  }
  .dcol {
    display: grid;
    gap: 6px;
    align-content: start;
    min-height: 90px;
    padding: 8px;
    border-radius: 12px;
    background: var(--surface);
  }
  .dcol.today {
    box-shadow: inset 0 0 0 2px var(--blue);
  }
  .dh {
    display: flex;
    gap: 6px;
    align-items: baseline;
  }
  .dh small {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--ink-3);
    font-weight: 700;
  }
  .call {
    display: grid;
    gap: 1px;
    text-align: left;
    padding: 6px 8px;
    border: 0;
    border-left: 4px solid var(--tone);
    border-radius: 8px;
    background: var(--tone-soft);
    color: inherit;
    font-size: 12px;
    cursor: pointer;
    min-width: 0;
  }
  .call b,
  .call small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .call small {
    color: var(--ink-3);
  }
  .none {
    font-size: 12px;
  }
  @media (max-width: 820px) {
    .wk {
      grid-template-columns: 1fr;
    }
    .dcol {
      min-height: 0;
    }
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
  .period {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
  }
  .seg {
    display: inline-flex;
    padding: 3px;
    gap: 2px;
    border-radius: 12px;
    background: var(--surface);
    border: 1px solid var(--line-2);
  }
  .seg a,
  .seg button {
    height: 30px;
    display: inline-flex;
    align-items: center;
    padding: 0 12px;
    border-radius: 9px;
    border: 0;
    background: transparent;
    font-weight: 600;
    font-size: 13.5px;
    color: var(--ink-2);
    text-decoration: none;
    cursor: pointer;
  }
  .seg .on {
    background: var(--raised);
    color: var(--ink);
    box-shadow: var(--shadow);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 18px;
    margin-bottom: 18px;
  }
  .panel {
    padding: 22px;
  }
  .side {
    display: grid;
    gap: 20px;
    align-content: start;
  }
  h2 {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0;
  }
  .tag {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 8px;
    background: var(--tone-soft);
    color: var(--tone);
  }
  .kpis {
    display: grid;
    grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
    gap: 18px 24px;
  }
  .kpis :global(.lg .value) {
    font-size: clamp(30px, 3vw, 46px);
  }
  .kpis.small {
    grid-template-columns: repeat(4, 1fr);
    padding-top: 18px;
    border-top: 1px solid var(--line-2);
  }
  .breakdown .head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    margin-bottom: 14px;
  }
  .scroll {
    overflow-x: auto;
    margin: 0 -22px;
    padding: 0 22px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
    min-width: 760px;
  }
  th {
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-3);
    text-align: right;
    padding: 6px 10px;
    white-space: nowrap;
  }
  th.name,
  td.name {
    text-align: left;
    padding-left: 0;
  }
  .groups th {
    padding-bottom: 2px;
  }
  .g {
    text-align: left;
    font-size: 11.5px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    border-bottom: 2px solid var(--tone, var(--line));
  }
  .g.sdr {
    --tone: var(--blue);
  }
  .g.close {
    --tone: var(--green);
  }
  td {
    padding: 11px 10px;
    border-top: 1px solid var(--line-2);
    text-align: right;
    white-space: nowrap;
  }
  .first {
    border-left: 1px solid var(--line-2);
  }
  td.name {
    white-space: normal;
    min-width: 180px;
  }
  td.name small {
    display: block;
    font-size: 12px;
    color: var(--ink-3);
    margin-top: 2px;
  }
  .link {
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    font-weight: 700;
    color: var(--ink);
    cursor: pointer;
    text-align: left;
  }
  .link:hover {
    color: var(--blue);
    text-decoration: underline;
  }
  .cash {
    font-weight: 700;
    color: var(--green);
  }
  tfoot td {
    border-top: 2px solid var(--line);
    font-weight: 700;
  }
  .foot {
    margin: 12px 0 0;
    font-size: 12.5px;
  }
  .empty {
    margin: 8px 0;
  }
  @media (max-width: 1100px) {
    .pair {
      grid-template-columns: 1fr;
    }
  }
  @media (max-width: 600px) {
    .kpis.small {
      grid-template-columns: repeat(2, 1fr);
    }
    .panel {
      padding: 16px;
    }
    .scroll {
      margin: 0 -16px;
      padding: 0 16px;
    }
  }
</style>
