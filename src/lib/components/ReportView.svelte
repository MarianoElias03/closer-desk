<script>
  // A report: headline numbers, calls and how long they run, leads, offers and packages, and one row per
  // person. Used for the whole site (Admin) and for one team (its owner and admins).
  import { goto } from '$app/navigation';
  import { money, pct } from '$lib/fmt.js';

  // r: from report(); base: this page's address; platform: the site-wide one (shows deleted offers)
  // offer: a shared offer's page (everyone using it), rather than a team's
  let { r, base, platform = false, offer = false } = $props();
  const PERIODS = [
    ['month', 'This month'],
    ['30d', 'Last 30 days'],
    ['90d', 'Last 90 days'],
    ['all', 'All time']
  ];
  const mins = (m) => (m == null ? '–' : m < 1 ? '<1 min' : `${Math.round(m)} min`);
  const one = (n) => (n == null ? '–' : n.toFixed(1));
  const range = $derived(r.period === 'all' ? 'all time' : `${r.from} to ${r.to}`);
</script>

<nav class="periods" aria-label="Period">
  {#each PERIODS as [k, label] (k)}
    <a href="{base}?p={k}" class:on={r.period === k} onclick={(e) => (e.preventDefault(), goto(`${base}?p=${k}`, { noScroll: true, keepFocus: true }))}>{label}</a>
  {/each}
</nav>

<section class="panel">
  <h2>Headline</h2>
  <p class="faint small">{range}. {r.activePeople} of {r.people} {r.people === 1 ? 'person' : 'people'} active.</p>
  <div class="tiles">
    <div><b class="num">{money(r.cash)}</b><span>Cash collected</span></div>
    <div><b class="num">{r.closed}</b><span>Closes</span></div>
    <div><b class="num">{r.calls}</b><span>Sales calls</span></div>
    <div><b class="num">{pct(r.showRate, 0)}</b><span>Show rate</span></div>
    <div><b class="num">{pct(r.closeRate, 0)}</b><span>Close rate (showed)</span></div>
    <div><b class="num">{r.dials}</b><span>Dials</span></div>
    <div><b class="num">{r.booked}</b><span>Booked from dialling</span></div>
    {#if platform}<div><b class="num">{money(r.cashAllTime)}</b><span>Cash ever collected on the platform</span></div>{/if}
  </div>
</section>

<div class="two">
  <section class="panel">
    <h2>Calls</h2>
    <dl>
      <div><dt>Average call (from recordings)</dt><dd class="num">{mins(r.avgRecordedMins)}</dd></div>
      <div><dt>Recorded calls</dt><dd class="num">{r.recordedCalls}</dd></div>
      <div><dt>Average booked length (calls that happened)</dt><dd class="num">{mins(r.avgBookedMins)}</dd></div>
      <div><dt>Showed</dt><dd class="num">{r.showed} of {r.calls}</dd></div>
    </dl>
  </section>
  <section class="panel">
    <h2>Leads</h2>
    <dl>
      <div><dt>Leads {platform ? 'on the platform' : offer ? 'on this offer' : 'in the team'}</dt><dd class="num">{r.leads.total}</dd></div>
      <div><dt>Added in this period</dt><dd class="num">{r.leads.added}</dd></div>
      <div><dt>Average added per person</dt><dd class="num">{one(r.leads.perPerson)}</dd></div>
      <div><dt>Average per active person</dt><dd class="num">{one(r.leads.perActive)}</dd></div>
    </dl>
  </section>
  <section class="panel">
    <h2>Offers and packages</h2>
    <dl>
      {#if platform}<div><dt>Offers ever created</dt><dd class="num">{r.offers.everCreated}</dd></div>{/if}
      <div><dt>{platform ? 'Offers now' : offer ? 'Copies in use (yours included)' : 'Offers counted for the team'}</dt><dd class="num">{r.offers.now} ({r.offers.active} active)</dd></div>
      {#if platform}<div><dt>Deleted offers</dt><dd class="num">{r.offers.deleted}</dd></div>{/if}
      <div><dt>Average packages per offer</dt><dd class="num">{one(r.offers.avgPackages)}</dd></div>
      <div><dt>Average package price</dt><dd class="num">{r.offers.avgPackagePrice == null ? '–' : money(r.offers.avgPackagePrice)}</dd></div>
    </dl>
  </section>
  {#if platform && r.deletedAllTime?.offers}
    <section class="panel">
      <h2>Kept from deleted offers</h2>
      <p class="faint small">Anonymous totals only. Included in "Cash ever collected" and the offer and package numbers.</p>
      <dl>
        <div><dt>Cash</dt><dd class="num">{money(r.deletedAllTime.cash)}</dd></div>
        <div><dt>Closes</dt><dd class="num">{r.deletedAllTime.closed}</dd></div>
        <div><dt>Calls</dt><dd class="num">{r.deletedAllTime.calls}</dd></div>
        <div><dt>Dials</dt><dd class="num">{r.deletedAllTime.dials}</dd></div>
        <div><dt>Leads</dt><dd class="num">{r.deletedAllTime.leads}</dd></div>
      </dl>
    </section>
  {/if}
</div>

<section class="panel">
  <h2>By person</h2>
  <!-- a phone gets one card per person instead of a wide table (nothing scrolls sideways) -->
  <ul class="cards">
    {#each r.perPerson as p (p.id)}
      <li>
        <a href="/u/{p.username}"><b>{p.name}</b> <span class="faint small">@{p.username}</span></a>
        <dl class="mini">
          <div><dt>Cash</dt><dd class="num">{money(p.cash)}</dd></div>
          <div><dt>Closes</dt><dd class="num">{p.closed}</dd></div>
          <div><dt>Calls</dt><dd class="num">{p.calls}</dd></div>
          <div><dt>Close rate</dt><dd class="num">{pct(p.closeRate, 0)}</dd></div>
          <div><dt>Avg call</dt><dd class="num">{mins(p.avgRecordedMins ?? p.avgBookedMins)}</dd></div>
          <div><dt>Dials</dt><dd class="num">{p.dials}</dd></div>
          <div><dt>Leads added</dt><dd class="num">{p.leadsAdded}</dd></div>
          <div><dt>Offers</dt><dd class="num">{p.activeOffers}{p.offers > p.activeOffers ? ` (+${p.offers - p.activeOffers})` : ''}</dd></div>
        </dl>
      </li>
    {/each}
  </ul>
  <div class="scroll">
    <table>
      <thead>
        <tr><th>Closer</th><th>Cash</th><th>Closes</th><th>Calls</th><th>Close rate</th><th>Avg call</th><th>Dials</th><th>Leads added</th><th>Offers</th></tr>
      </thead>
      <tbody>
        {#each r.perPerson as p (p.id)}
          <tr>
            <td><a href="/u/{p.username}">{p.name}</a><span class="faint small">@{p.username}</span></td>
            <td class="num">{money(p.cash)}</td>
            <td class="num">{p.closed}</td>
            <td class="num">{p.calls}</td>
            <td class="num">{pct(p.closeRate, 0)}</td>
            <td class="num">{mins(p.avgRecordedMins ?? p.avgBookedMins)}</td>
            <td class="num">{p.dials}</td>
            <td class="num">{p.leadsAdded}</td>
            <td class="num">{p.activeOffers}{p.offers > p.activeOffers ? ` (+${p.offers - p.activeOffers})` : ''}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="faint small">Avg call uses recordings where there are some, otherwise the booked length. Offers in brackets are archived.{platform ? '' : offer ? " Each person's numbers are from this offer only." : " Only the offers each person counts for this team are included."}</p>
</section>

<style>
  .periods {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-bottom: 14px;
  }
  .periods a {
    padding: 6px 11px;
    border-radius: 9px;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-2);
    text-decoration: none;
  }
  .periods a.on {
    background: var(--ink);
    color: var(--chalk);
  }
  .panel {
    padding: 20px;
    margin-bottom: 16px;
    min-width: 0;
  }
  h2 {
    margin: 0 0 6px;
    font-size: 18px;
  }
  .small {
    font-size: 12.5px;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 16px;
    margin-top: 12px;
  }
  .tiles div {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .tiles b {
    font-size: min(28px, 7vw);
    white-space: nowrap;
  }
  .tiles span {
    font-size: 13px;
    color: var(--ink-2);
    font-weight: 600;
  }
  .two {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    gap: 0 16px;
  }
  dl {
    margin: 8px 0 0;
    display: grid;
    gap: 8px;
  }
  dl div {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--line-2);
  }
  dl div:last-child {
    border-bottom: 0;
    padding-bottom: 0;
  }
  dt {
    color: var(--ink-2);
    font-size: 14px;
  }
  dd {
    margin: 0;
    font-weight: 700;
    white-space: nowrap;
  }
  .scroll {
    margin-top: 8px;
  }
  .cards {
    display: none;
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
    gap: 10px;
  }
  .cards li {
    padding: 12px;
    border: 1px solid var(--line-2);
    border-radius: 12px;
    background: var(--raised);
  }
  .cards a {
    color: var(--ink);
    text-decoration: none;
  }
  .mini {
    grid-template-columns: 1fr 1fr;
    gap: 6px 14px;
    margin-top: 8px;
  }
  .mini div {
    padding-bottom: 4px;
  }
  .mini dt {
    font-size: 13px;
  }
  @media (max-width: 760px) {
    .cards {
      display: grid;
    }
    .scroll {
      display: none;
    }
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }
  th,
  td {
    text-align: right;
    padding: 8px 10px;
    border-bottom: 1px solid var(--line-2);
    white-space: nowrap;
  }
  th:first-child,
  td:first-child {
    text-align: left;
  }
  th {
    font-size: 12px;
    color: var(--ink-3);
    font-weight: 700;
  }
  td a {
    color: var(--ink);
    font-weight: 700;
    text-decoration: none;
    margin-right: 6px;
  }
  td a:hover {
    text-decoration: underline;
  }
</style>
