<script>
  import PeriodSwitch from '$lib/components/PeriodSwitch.svelte';
  import Stat from '$lib/components/Stat.svelte';
  import DayChart from '$lib/components/DayChart.svelte';
  import Icon from '$lib/components/Icon.svelte';
  import { chartRows, change } from '$lib/period.js';
  import { money, pct, num } from '$lib/fmt.js';
  import { stack } from '$lib/stack.js';
  import { invalidateAll } from '$app/navigation';
  import { toast } from '$lib/toast.svelte.js';

  let { data } = $props();
  const words = $derived(data.period.cmp?.words);
  const per = (a, b) => (b ? a / b : null);

  // the numbers that tie spend to sales
  function figures(ads, sales) {
    if (!ads || !sales) return null;
    return {
      spend: ads.spend,
      results: ads.leads + ads.messages,
      cpr: per(ads.spend, ads.leads + ads.messages),
      cpc: per(ads.spend, ads.clicks),
      ctr: per(ads.clicks, ads.impressions),
      reach: ads.reach,
      perBooked: per(ads.spend, sales.booked),
      perShow: per(ads.spend, sales.shows),
      perClose: per(ads.spend, sales.closes),
      roas: per(sales.cash, ads.spend),
      booked: sales.booked,
      closes: sales.closes,
      cash: sales.cash
    };
  }
  const f = $derived(figures(data.ads?.total, data.sales));
  const p = $derived(figures(data.prevAds, data.prevSales));
  const vs = (k, as) => (f && p ? change(f[k], p[k], words, as, (n) => money(n)) : null);
  const dollars = (n) => (n == null ? '–' : money(n, n < 100));
  const rows = $derived(data.ads ? chartRows(data.period, data.ads.daily.map((d) => ({ date: d.date, spend: Math.round(d.spend) })), ['spend']) : []);

  async function pick(e) {
    const r = await fetch('/api/ads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: e.currentTarget.value }) });
    if (!r.ok) return toast((await r.json().catch(() => ({}))).message || 'Could not switch', 'error');
    await invalidateAll();
  }
</script>

<svelte:head><title>Ads · Closer Desk</title></svelte:head>

<header class="top">
  <div>
    <h1>Ads</h1>
    <p class="muted">Your Meta ad spend next to what it turned into: booked calls, shows, closes and cash on {data.offer?.name || 'this offer'}.</p>
  </div>
</header>

{#if !data.available}
  <section class="panel empty">
    <p>Connect Instagram through Meta's Unified login and share an ad account when it asks. Then your ad numbers show here.</p>
    <a class="btn primary" href="/integrations"><Icon name="layers" size={16} />Integrations</a>
  </section>
{:else if data.error}
  <section class="panel empty"><p class="warn">Meta didn't send the ad numbers: {data.error}</p></section>
{:else if !data.account}
  <section class="panel empty">
    <p>No ad account was shared with Closer Desk. In the Inbox, disconnect Instagram and connect again, and pick your ad account in the "Ad account" box.</p>
    <a class="btn" href="/inbox"><Icon name="chat" size={16} />Inbox</a>
  </section>
{:else}
  <div class="pick">
    <PeriodSwitch period={data.period} base="/reporting/ads" today={data.today} />
    {#if data.accounts.length > 1}
      <label class="acct">Ad account
        <select value={data.account.id} onchange={pick}>{#each data.accounts as a}<option value={a.id}>{a.name}</option>{/each}</select>
      </label>
    {:else}
      <span class="faint small">{data.account.name} · {data.account.currency}</span>
    {/if}
  </div>

  <section class="panel board">
    <div class="kpis">
      <Stat size="lg" label="Ad spend" value={f.spend} format={dollars} hint={vs('spend', 'money')} />
      <Stat size="lg" label="Cost per booked call" value={f.perBooked} format={dollars} hint={vs('perBooked', 'money')} />
      <Stat size="lg" label="Cost per close" value={f.perClose} format={dollars} hint={vs('perClose', 'money')} />
      <Stat size="lg" label="Return on ad spend" value={f.roas} format={(n) => (n == null ? '–' : `${num(n, 2)}×`)} tone="green" hint={f.roas != null ? `${money(f.cash)} cash on ${money(f.spend)} spend` : 'No spend yet'} />
    </div>
    <div class="kpis small">
      <Stat size="sm" label="Cost per show" value={f.perShow} format={dollars} />
      <Stat size="sm" label="Leads and chats started" value={f.results} hint={f.cpr != null ? `${dollars(f.cpr)} each` : null} />
      <Stat size="sm" label="Cost per click" value={f.cpc} format={dollars} />
      <Stat size="sm" label="Click-through rate" value={f.ctr} format={(n) => (n == null ? '–' : pct(n, 2))} />
    </div>
    <p class="faint small">Sales side, same days: {f.booked} booked call{f.booked === 1 ? '' : 's'}, {f.closes} close{f.closes === 1 ? '' : 's'}, {money(f.cash)} cash. It counts every booking on this offer, not only ones from ads.</p>
  </section>

  {#if data.period.kind !== 'day' && rows.length}
    <section class="panel chart">
      <h2>Spend by day</h2>
      <DayChart days={rows} fields={[{ key: 'spend', label: 'Spend ($)', tone: 'blue' }]} today={data.today} unit="dollars" />
    </section>
  {/if}

  <section class="panel">
    <h2>Campaigns</h2>
    {#if data.ads.campaigns.length}
      <table class="camps" use:stack>
        <thead><tr><th>Campaign</th><th>Spend</th><th>Reach</th><th>Clicks</th><th>Cost per click</th><th>Leads and chats</th><th>Cost each</th></tr></thead>
        <tbody>
          {#each data.ads.campaigns as c (c.id)}
            <tr>
              <td data-label="Campaign"><strong>{c.name}</strong></td>
              <td data-label="Spend">{money(c.spend, true)}</td>
              <td data-label="Reach">{c.reach.toLocaleString()}</td>
              <td data-label="Clicks">{c.clicks.toLocaleString()}</td>
              <td data-label="Cost per click">{dollars(per(c.spend, c.clicks))}</td>
              <td data-label="Leads and chats">{c.leads + c.messages}</td>
              <td data-label="Cost each">{dollars(per(c.spend, c.leads + c.messages))}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {:else}
      <p class="faint">No campaigns ran in this period.</p>
    {/if}
  </section>
{/if}

<style>
  .pick {
    margin: -10px 0 18px;
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    justify-content: space-between;
  }
  .acct {
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }
  .acct select {
    padding: 6px 8px;
    border-radius: var(--r-ctl);
    border: 1px solid var(--line);
    background: var(--raised);
    color: var(--ink);
  }
  .panel {
    padding: 20px;
    margin-bottom: 18px;
  }
  .panel h2 {
    margin: 0 0 12px;
    font-size: 18px;
  }
  .empty {
    display: grid;
    gap: 12px;
    justify-items: start;
  }
  .empty p {
    margin: 0;
  }
  .board {
    display: grid;
    gap: 22px;
  }
  .board p {
    margin: 0;
  }
  .kpis {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 18px 28px;
  }
  .kpis.small {
    padding-top: 18px;
    border-top: 1px solid var(--line-2);
  }
  .camps {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }
  .camps th,
  .camps td {
    text-align: left;
    padding: 9px 10px;
    border-bottom: 1px solid var(--line-2);
  }
  .camps th {
    font-size: 12px;
    color: var(--ink-3);
    font-weight: 600;
  }
  .warn {
    color: var(--red);
  }
  @media (max-width: 900px) {
    .kpis {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .panel {
      padding: 16px;
    }
  }
</style>
