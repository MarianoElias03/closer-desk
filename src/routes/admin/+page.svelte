<script>
  import { stack } from '$lib/stack.js';
  import { invalidateAll } from '$app/navigation';
  import Icon from '$lib/components/Icon.svelte';
  import { money, relative } from '$lib/fmt.js';
  import { toast } from '$lib/toast.svelte.js';

  let { data } = $props();
  let note = $state('');
  let link = $state('');
  let busy = $state(false);
  let openErr = $state(null);

  const mb = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : `${Math.round(b / 1048576)} MB`);
  const when = (iso) => (iso ? relative(iso) : 'never');
  const hurting = $derived(data.users.filter((u) => u.problems.length));

  async function act(action, extra = {}) {
    busy = true;
    try {
      const r = await fetch('/api/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...extra }) });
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
    const j = await act('invite', { note });
    if (!j) return;
    link = j.link;
    note = '';
    try {
      await navigator.clipboard.writeText(j.link);
      toast('Invite link copied');
    } catch {}
    invalidateAll();
  }
  async function revoke(id) {
    if (await act('revoke-invite', { inviteId: id })) invalidateAll();
  }
  async function viewAs(u) {
    if (await act('view-as', { userId: u.id })) location.href = '/dashboard';
  }
</script>

<svelte:head><title>Admin · Closer Desk</title></svelte:head>

<header class="top">
  <h1>Admin</h1>
  <p class="muted">Everyone's numbers, what needs fixing, and the tools to fix it. Changes you make here are kept in the admin log.</p>
  <a class="btn small primary" href="/admin/report"><Icon name="chart" size={14} />Platform report</a>
</header>

<section class="tiles">
  <div class="panel tile"><span class="k">Closers</span><b>{data.users.filter((u) => !u.disabled).length}</b><span class="faint">{data.users.filter((u) => u.disabled).length} disabled</span></div>
  <div class="panel tile"><span class="k">Calls this month</span><b>{data.totals.calls}</b><span class="faint">{data.totals.noShows} no-shows</span></div>
  <div class="panel tile"><span class="k">Closed</span><b>{data.totals.closed}</b><span class="faint">{money(data.totals.cash)} cash</span></div>
  <div class="panel tile"><span class="k">Dials</span><b>{data.totals.dials}</b><span class="faint">{data.totals.booked} booked</span></div>
  <div class="panel tile" class:bad={data.system.errors24h}><span class="k">Errors (24h)</span><b>{data.system.errors24h}</b><span class="faint">{data.system.transcripts.error} failed transcripts</span></div>
</section>

{#if hurting.length}
  <section class="panel warn">
    <h2>Needs attention</h2>
    <ul class="probs">
      {#each hurting as u (u.id)}
        {#each u.problems as p}
          <li><a href="/admin/users/{u.id}"><b>{u.name || u.username}</b></a> <span>{p}</span></li>
        {/each}
      {/each}
    </ul>
  </section>
{/if}

<section class="panel">
  <div class="head">
    <h2>Closers</h2>
    <p class="faint">This month, {data.month}. Open one for their offers, devices and errors, or view the app as them.</p>
  </div>
  <div class="tablewrap">
    <table use:stack>
      <thead>
        <tr>
          <th>Closer</th>
          <th class="num">Offers</th>
          <th class="num">Leads</th>
          <th class="num">Dials</th>
          <th class="num">Calls</th>
          <th class="num">Closed</th>
          <th class="num">Cash</th>
          <th>Connected</th>
          <th>Last seen</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {#each data.users as u (u.id)}
          <tr class:off={u.disabled}>
            <td class="who">
              <a href="/admin/users/{u.id}">{u.name || u.username}</a>
              <span class="faint small">{u.email || `@${u.username}`}{u.email && !u.verified ? ' (not confirmed)' : ''}{u.isAdmin ? ' · admin' : ''}{u.disabled ? ' · disabled' : ''}</span>
            </td>
            <td class="num">{u.offers}</td>
            <td class="num">{u.leads}</td>
            <td class="num">{u.month.dials}</td>
            <td class="num">{u.month.calls}</td>
            <td class="num">{u.month.closed}</td>
            <td class="num">{money(u.month.cash)}</td>
            <td>
              <div class="conn">
                <span class:on={u.connected.google} title="Google accounts">Google{u.connected.google > 1 ? ` ×${u.connected.google}` : ''}</span>
                <span class:on={u.connected.fathom}>Fathom</span>
                <span class:on={u.connected.forms}>Forms</span>
              </div>
            </td>
            <td class="small">{when(u.lastSeen)}{#if u.problems.length}<span class="dot" title="{u.problems.length} problem(s)"></span>{/if}</td>
            <td class="acts">
              {#if u.id !== data.me}<button class="btn small ghost" disabled={busy || u.disabled} onclick={() => viewAs(u)}>View as</button>{/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<section class="panel">
  <div class="head">
    <h2>Sign-ups</h2>
    <p class="faint">Who can make an account. Everyone confirms their email with a code before they can use it.</p>
  </div>
  <div class="modes" role="radiogroup" aria-label="Who can sign up">
    {#each [['open', 'Anyone', 'A "Create an account" link on the sign-in page'], ['invite', 'Invite only', 'Only people with an invite link'], ['closed', 'Closed', 'No new accounts']] as [k, label, hint]}
      <button class="mode" class:on={data.signupMode === k} role="radio" aria-checked={data.signupMode === k} disabled={busy} onclick={async () => (await act('signup-mode', { mode: k })) && invalidateAll()}>
        <b>{label}</b><span class="faint small">{hint}</span>
      </button>
    {/each}
  </div>
  {#if !data.system.email}
    <p class="warnline">Email isn't set up yet, so sign-up codes and password resets only go to the server log. Add the SMTP settings to the server's .env file.</p>
  {/if}
  {#if data.signupMode === 'open' && !data.system.botCheck}
    <p class="faint small">Tip: add a Cloudflare Turnstile key so bots can't make accounts.</p>
  {/if}
</section>

<section class="panel">
  <div class="head">
    <h2>Invite a closer</h2>
    <p class="faint">Each link works once and expires after 7 days, even when sign-ups are closed. They sign up with their email and start with an empty account of their own.</p>
  </div>
  <form class="invite" onsubmit={(e) => (e.preventDefault(), invite())}>
    <label class="field">Who it's for (just for you)<input bind:value={note} maxlength="80" placeholder="e.g. Sam from the sales team" /></label>
    <button class="btn primary" disabled={busy}><Icon name="link" size={16} />Make invite link</button>
  </form>
  {#if link}
    <p class="linkbox"><code>{link}</code><button class="btn small" onclick={() => navigator.clipboard.writeText(link).then(() => toast('Copied'))}>Copy</button></p>
  {/if}
  {#if data.invites.length}
    <ul class="invites">
      {#each data.invites as i (i.id)}
        <li>
          <span><b>{i.note || 'Invite'}</b> <span class="faint small">made {when(i.createdAt)}</span></span>
          {#if i.usedBy}<span class="chip ok">Joined as @{i.usedBy}</span>
          {:else if i.expiresAt < new Date().toISOString()}<span class="chip">Expired</span>
          {:else}<span class="chip open">Waiting</span><button class="btn small ghost" disabled={busy} onclick={() => revoke(i.id)}>Cancel</button>{/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<section class="panel">
  <div class="head">
    <h2>Server</h2>
    <p class="faint">Version {data.system.version}, running since {when(data.system.startedAt)}.</p>
  </div>
  <dl class="sys">
    <div><dt>Memory</dt><dd>{data.system.memoryMb} MB</dd></div>
    <div><dt>Database</dt><dd>{mb(data.system.dbBytes)}</dd></div>
    <div><dt>Recordings</dt><dd>{mb(data.system.filesBytes)}</dd></div>
    <div><dt>Email</dt><dd>{data.system.email || 'Not set up'}</dd></div>
    <div><dt>Transcription</dt><dd>{data.system.transcription ? `${data.system.transcripts.queued + data.system.transcripts.working} waiting, ${data.system.transcripts.done} done` : 'Off'}</dd></div>
  </dl>
</section>

<section class="panel">
  <div class="head">
    <h2>Errors</h2>
    <p class="faint">{data.errors.length ? 'Newest first. Click one for the details.' : 'Nothing has gone wrong.'}</p>
  </div>
  {#if data.errors.length}
    <ul class="errs">
      {#each data.errors as e (e.id)}
        <li>
          <button class="erow" onclick={() => (openErr = openErr === e.id ? null : e.id)}>
            <span class="faint small">{when(e.at)}</span>
            <span class="msg">{e.message}</span>
            <span class="faint small">{e.user ? `@${e.user} · ` : ''}{e.path}</span>
          </button>
          {#if openErr === e.id}<pre>{e.stack || e.message}</pre>{/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<section class="panel">
  <div class="head"><h2>Admin log</h2></div>
  {#if data.history.length}
    <ul class="log">
      {#each data.history as h}
        <li><span class="faint small">{when(h.at)}</span> <b>@{h.admin}</b> {h.action.replace(/-/g, ' ')}{h.target ? ` @${h.target}` : ''}{h.detail ? ` (${h.detail})` : ''}</li>
      {/each}
    </ul>
  {:else}<p class="faint">Nothing yet.</p>{/if}
</section>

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
  .head h2,
  h2 {
    margin: 0;
  }
  .head p {
    margin: 4px 0 14px;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 12px;
    margin-bottom: 18px;
  }
  .tile {
    display: grid;
    gap: 2px;
    padding: 16px 18px;
    margin: 0;
  }
  .tile .k {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }
  .tile b {
    font-size: 28px;
    font-variant-numeric: tabular-nums;
  }
  .tile.bad b {
    color: var(--red);
  }
  .warn {
    border-left: 4px solid var(--red);
  }
  .modes {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 8px;
  }
  .mode {
    display: grid;
    gap: 2px;
    text-align: left;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid var(--line-2);
    background: transparent;
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  .mode.on {
    border-color: var(--blue);
    box-shadow: inset 0 0 0 1px var(--blue);
  }
  .warnline {
    margin: 12px 0 0;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--yellow-soft, #fff4d6);
    font-size: 14px;
  }
  .probs,
  .invites,
  .errs,
  .log {
    list-style: none;
    margin: 10px 0 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .probs li {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 14px;
  }
  .probs a {
    color: inherit;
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
    white-space: nowrap;
  }
  tr.off {
    opacity: 0.55;
  }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .who {
    display: grid;
    gap: 2px;
  }
  .who a {
    font-weight: 700;
    color: inherit;
  }
  .small {
    font-size: 12.5px;
  }
  .conn {
    display: flex;
    gap: 4px;
  }
  .conn span {
    font-size: 11.5px;
    font-weight: 700;
    padding: 2px 6px;
    border-radius: 99px;
    background: var(--line-2);
    color: var(--ink-3);
  }
  .conn span.on {
    background: var(--green-soft, #dff3e4);
    color: var(--ink);
  }
  .dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    margin-left: 6px;
    border-radius: 50%;
    background: var(--red);
  }
  .acts {
    text-align: right;
  }
  .invite {
    display: flex;
    gap: 10px;
    align-items: end;
    flex-wrap: wrap;
  }
  .invite .field {
    flex: 1 1 240px;
  }
  .linkbox {
    display: flex;
    gap: 8px;
    align-items: center;
    margin: 12px 0 0;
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
  .invites li {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
  .invites li > span:first-child {
    flex: 1;
    min-width: 0;
  }
  .chip {
    font-size: 12px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 99px;
    background: var(--line-2);
  }
  .chip.ok {
    background: var(--green-soft, #dff3e4);
  }
  .chip.open {
    background: var(--blue-soft, #e1ecfb);
  }
  .sys {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 12px;
    margin: 0;
  }
  .sys dt {
    font-size: 12.5px;
    color: var(--ink-3);
  }
  .sys dd {
    margin: 2px 0 0;
    font-weight: 700;
  }
  .erow {
    display: grid;
    grid-template-columns: 7em 1fr auto;
    gap: 10px;
    width: 100%;
    text-align: left;
    background: none;
    border: 0;
    padding: 6px 0;
    border-bottom: 1px solid var(--line-2);
    cursor: pointer;
    font: inherit;
    color: inherit;
  }
  .msg {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  pre {
    margin: 6px 0 4px;
    padding: 10px;
    border-radius: 8px;
    background: var(--line-2);
    font-size: 12px;
    overflow-x: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .log li {
    font-size: 14px;
  }
  @media (max-width: 560px) {
    .panel {
      padding: 16px;
    }
    .erow {
      grid-template-columns: 1fr;
      gap: 2px;
    }
  }
</style>
