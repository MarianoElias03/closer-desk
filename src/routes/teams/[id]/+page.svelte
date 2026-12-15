<script>
  import { ask } from '$lib/confirm.svelte.js';
  import { goto, invalidateAll } from '$app/navigation';
  import Icon from '$lib/components/Icon.svelte';
  import { money, pct, relative } from '$lib/fmt.js';
  import { CALL_OUTCOMES } from '$lib/stats.js';
  import { toast } from '$lib/toast.svelte.js';

  let { data } = $props();
  const manager = $derived(['owner', 'admin'].includes(data.myRole));
  const owner = $derived(data.myRole === 'owner');
  let link = $state('');
  let busy = $state(false);
  let picked = $state(data.myOffers.filter((o) => o.counted).map((o) => o.id));
  let newName = $state(data.team.name);
  $effect(() => {
    picked = data.myOffers.filter((o) => o.counted).map((o) => o.id);
  });

  const PERIODS = [
    ['week', 'This week'],
    ['month', 'This month'],
    ['last-month', 'Last month'],
    ['all', 'All time']
  ];
  const COLS = [
    ['cash', 'Cash', (m) => money(m.cash)],
    ['closed', 'Closed', (m) => m.closed],
    ['closeRate', 'Close rate', (m) => pct(m.closeRate, 0)],
    ['showRate', 'Show rate', (m) => pct(m.showRate, 0)],
    ['calls', 'Calls', (m) => m.calls],
    ['dials', 'Dials', (m) => m.dials],
    ['booked', 'Booked', (m) => m.booked]
  ];
  const ranked = $derived(
    [...data.members].sort((a, b) => (b[data.sort] ?? -1) - (a[data.sort] ?? -1) || b.cash - a.cash || a.name.localeCompare(b.name))
  );
  const leader = $derived(ranked[0] && (ranked[0][data.sort] || 0) > 0 ? ranked[0] : null);
  const url = (p, s) => `?p=${p}&s=${s}`;

  async function act(action, extra = {}, confirmText) {
    if (confirmText && !(await ask(confirmText, { yes: 'Yes' }))) return null;
    busy = true;
    try {
      const r = await fetch(`/api/teams/${data.team.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...extra }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'That did not work');
      return j;
    } catch (e) {
      toast(e.message, 'error');
      return null;
    } finally {
      busy = false;
    }
  }
  async function invite() {
    const j = await act('invite', {}, link ? 'Make a new link? The old one stops working.' : null);
    if (!j) return;
    link = j.link;
    try {
      await navigator.clipboard.writeText(j.link);
      toast(`Link copied. It works for ${j.days} days.`);
    } catch {}
  }
  async function saveOffers() {
    if (await act('offers', { offerIds: picked })) {
      toast('Saved');
      invalidateAll();
    }
  }
  const toggle = (id) => (picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  async function leave() {
    if (await act('leave', {}, owner ? `Leave ${data.team.name}? Someone else becomes the owner (or the team is deleted if you're the last one).` : `Leave ${data.team.name}?`)) goto('/teams');
  }
  async function del() {
    if (await act('delete', {}, `Delete ${data.team.name} for everyone? Nobody's own data is touched.`)) goto('/teams');
  }
</script>

<svelte:head><title>{data.team.name} · Closer Desk</title></svelte:head>

<p class="back"><a href="/teams">Teams</a></p>
<header class="top">
  <h1>{data.team.name}</h1>
  <p class="muted">{data.members.length} closer{data.members.length === 1 ? '' : 's'} · you're {data.myRole === 'member' ? 'a member' : `the ${data.myRole}`}</p>
</header>

<section class="panel">
  <div class="head">
    <h2>Leaderboard</h2>
    <nav class="periods" aria-label="Period">
      {#each PERIODS as [k, label]}<a href={url(k, data.sort)} class:on={data.period === k}>{label}</a>{/each}
    </nav>
  </div>
  {#if leader}
    <p class="lead"><Icon name="trophy" size={18} /> <b>{leader.name}</b> leads on {COLS.find((c) => c[0] === data.sort)[1].toLowerCase()}: {COLS.find((c) => c[0] === data.sort)[2](leader)}</p>
  {/if}
  <div class="tablewrap">
    <table>
      <thead>
        <tr>
          <th class="rank">#</th>
          <th>Closer</th>
          {#each COLS as [k, label]}
            <th class="num"><a href={url(data.period, k)} class:on={data.sort === k} title="Rank by {label.toLowerCase()}">{label}</a></th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each ranked as m, i (m.id)}
          <tr class:mine={m.id === data.me}>
            <td class="rank">{i + 1}</td>
            <td class="who"><b>{m.name}</b>{#if m.id === data.me}<span class="faint small">(you)</span>{/if}{#if !m.offers}<span class="faint small">No offers counted yet</span>{/if}</td>
            {#each COLS as [k, , show]}<td class="num" class:sorted={data.sort === k}>{show(m)}</td>{/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="faint small note">Numbers come from each closer's Closing and Dialling stats on the offers they count for this team. Close rate is closes out of calls that showed.</p>
</section>

<section class="panel">
  <h2>Calls for review</h2>
  {#if data.reviews.length}
    <ul class="reviews">
      {#each data.reviews as r (r.callId)}
        {@const o = CALL_OUTCOMES.find((x) => x.key === r.outcome)}
        <li>
          <a href="/teams/{data.team.id}/calls/{encodeURIComponent(r.callId)}">
            <span class="rt"><b>{r.closer}</b> · {r.prospect}, {new Date(r.start).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}{#if o && r.outcome !== 'pending'} · {o.label}{/if}</span>
            {#if r.ask}<span class="rask">“{r.ask}”</span>{/if}
            <span class="faint small">{r.notes ? `${r.notes} note${r.notes === 1 ? '' : 's'}, last ${relative(r.lastNote)}` : 'No notes yet'} · up {relative(r.nominatedAt)}</span>
          </a>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="faint">No calls up for review yet. Open one of your calls and press <b>Put up for review</b> under Team review; everyone here can listen and leave notes at moments in it.</p>
  {/if}
</section>

<section class="panel">
  <h2>Your offers in this team</h2>
  <p class="faint">Pick the offers whose numbers count on this leaderboard. Only totals are shared, never your leads or calls (except calls you put up for review).</p>
  {#if data.myOffers.length}
    <ul class="offers">
      {#each data.myOffers as o (o.id)}
        <li><label><input type="checkbox" checked={picked.includes(o.id)} onchange={() => toggle(o.id)} /> {o.name}{o.archived ? ' (archived)' : ''}</label></li>
      {/each}
    </ul>
    <button class="btn small primary" disabled={busy} onclick={saveOffers}>Save</button>
  {:else}<p class="faint">You have no offers yet.</p>{/if}
</section>

<section class="panel">
  <h2>Closers</h2>
  {#if manager}
    <div class="invite">
      <button class="btn primary small" disabled={busy} onclick={invite}><Icon name="link" size={14} />{link ? 'New invite link' : 'Invite link'}</button>
      {#if data.team.invite_expires}<button class="btn small ghost" disabled={busy} onclick={async () => (await act('stop-invite')) && ((link = ''), invalidateAll())}>Turn off the link</button>{/if}
      <span class="faint small">{data.team.invite_expires ? `A link is active until ${new Date(data.team.invite_expires).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}.` : 'No invite link is active.'} Anyone with it can join, and make an account if they need one.</span>
    </div>
    {#if link}<p class="linkbox"><code>{link}</code><button class="btn small" onclick={() => navigator.clipboard.writeText(link).then(() => toast('Copied'))}>Copy</button></p>{/if}
  {/if}
  <ul class="members">
    {#each data.members as m (m.id)}
      <li>
        <span><b>{m.name}</b> <span class="faint small">{m.role}</span></span>
        {#if m.id !== data.me && m.role !== 'owner'}
          <span class="acts">
            {#if owner}
              {#if m.role === 'admin'}<button class="btn small ghost" disabled={busy} onclick={async () => (await act('role', { userId: m.id, role: 'member' })) && invalidateAll()}>Make member</button>
              {:else}<button class="btn small ghost" disabled={busy} onclick={async () => (await act('role', { userId: m.id, role: 'admin' })) && invalidateAll()}>Make admin</button>{/if}
            {/if}
            {#if manager && (owner || m.role === 'member')}<button class="btn small ghost" disabled={busy} onclick={async () => (await act('remove', { userId: m.id }, `Remove ${m.name} from the team?`)) && invalidateAll()}>Remove</button>{/if}
          </span>
        {/if}
      </li>
    {/each}
  </ul>
</section>

<section class="panel">
  <h2>Team settings</h2>
  {#if manager}
    <form class="rename" onsubmit={async (e) => (e.preventDefault(), (await act('rename', { name: newName })) && (toast('Renamed'), invalidateAll()))}>
      <label class="field">Team name<input bind:value={newName} maxlength="60" required /></label>
      <button class="btn small" disabled={busy}>Rename</button>
    </form>
  {/if}
  <div class="acts">
    <button class="btn small ghost" disabled={busy} onclick={leave}>Leave team</button>
    {#if owner}<button class="btn small danger" disabled={busy} onclick={del}>Delete team</button>{/if}
  </div>
</section>

<style>
  .back {
    margin: 0 0 6px;
    font-size: 14px;
  }
  .back a::before {
    content: '← ';
  }
  .top {
    margin-bottom: 18px;
  }
  .top p {
    margin: 6px 0 0;
  }
  .panel {
    padding: 22px;
    margin-bottom: 18px;
  }
  h2 {
    margin: 0 0 6px;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 10px;
  }
  .periods {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }
  .periods a {
    padding: 5px 10px;
    border-radius: 99px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
    text-decoration: none;
    border: 1px solid var(--line-2);
  }
  .periods a.on {
    background: var(--ink);
    color: var(--raised, #fff);
    border-color: var(--ink);
  }
  .lead {
    display: flex;
    gap: 6px;
    align-items: center;
    margin: 0 0 10px;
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
  th a {
    color: var(--ink-2);
    text-decoration: none;
  }
  th a.on {
    color: var(--ink);
    text-decoration: underline;
  }
  td {
    padding: 9px 8px;
    border-bottom: 1px solid var(--line-2);
    white-space: nowrap;
  }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  td.sorted {
    font-weight: 750;
  }
  .rank {
    width: 2em;
    color: var(--ink-3);
    font-weight: 700;
  }
  tr.mine {
    background: var(--blue-soft, #e1ecfb);
  }
  .who .small {
    display: block;
  }
  .small {
    font-size: 12.5px;
  }
  .note {
    margin: 10px 0 0;
  }
  .faint {
    margin: 0 0 10px;
  }
  .reviews {
    list-style: none;
    margin: 6px 0 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .reviews a {
    display: grid;
    gap: 2px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    color: inherit;
    text-decoration: none;
  }
  .reviews a:hover {
    border-color: var(--blue);
  }
  .rask {
    font-size: 14px;
    color: var(--ink-2, var(--ink));
    overflow-wrap: anywhere;
  }
  .reviews .small {
    margin: 0;
  }
  .offers,
  .members {
    list-style: none;
    margin: 0 0 12px;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .offers label {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .members li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .acts {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .invite {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    margin: 6px 0 12px;
  }
  .invite .faint {
    margin: 0;
  }
  .linkbox {
    display: flex;
    gap: 8px;
    align-items: center;
    margin: 0 0 12px;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--line-2);
    overflow: hidden;
  }
  .linkbox code {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
  }
  .rename {
    display: flex;
    gap: 8px;
    align-items: end;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }
  .rename .field {
    flex: 1 1 220px;
  }
  .btn.danger {
    color: var(--red);
  }
  @media (max-width: 560px) {
    .panel {
      padding: 16px;
    }
  }
</style>
