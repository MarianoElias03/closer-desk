<script>
  import { ask } from '$lib/confirm.svelte.js';
  import { invalidateAll } from '$app/navigation';
  import { money, relative } from '$lib/fmt.js';
  import { toast } from '$lib/toast.svelte.js';

  let { data } = $props();
  const u = $derived(data.u);
  const self = $derived(u.id === data.me);
  let busy = $state(false);
  let temp = $state('');
  const when = (iso) => (iso ? relative(iso) : 'never');

  async function act(action, confirmText) {
    if (confirmText && !(await ask(confirmText, { yes: 'Yes' }))) return null;
    busy = true;
    try {
      const r = await fetch('/api/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, userId: u.id }) });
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
  const run = async (action, msg, confirmText) => {
    const j = await act(action, confirmText);
    if (j) {
      toast(msg);
      invalidateAll();
    }
    return j;
  };
  async function reset() {
    const j = await act('reset-password', `Give @${u.username} a new password? They're signed out everywhere until they use it.`);
    if (j) temp = j.password;
  }
  async function viewAs() {
    if (await act('view-as')) location.href = '/dashboard';
  }
  async function sync() {
    const j = await act('sync');
    if (j) {
      toast(j.errors?.length ? `Synced with problems: ${j.errors[0]}` : `Synced ${j.calendar?.kept ?? 0} calls`, j.errors?.length ? 'error' : 'ok');
      invalidateAll();
    }
  }
</script>

<svelte:head><title>{u.name || u.username} · Admin · Closer Desk</title></svelte:head>

<p class="back"><a href="/admin">Admin</a></p>
<header class="top">
  <h1>{u.name || u.username}</h1>
  <p class="muted">@{u.username}{u.isAdmin ? ' · admin' : ''}{u.disabled ? ' · disabled' : ''} · joined {when(u.createdAt)} · last seen {when(u.lastSeen)}</p>
</header>

<section class="panel">
  <h2>Support</h2>
  <div class="acts">
    {#if !self}<button class="btn primary" disabled={busy || u.disabled} onclick={viewAs}>View the app as them</button>{/if}
    <button class="btn" disabled={busy} onclick={sync}>Sync their calendar and recordings now</button>
    {#if !self}<button class="btn" disabled={busy} onclick={reset}>Reset password</button>{/if}
    <button class="btn" disabled={busy || !u.devices} onclick={() => run('sign-out', 'Signed out everywhere', `Sign @${u.username} out on every device?`)}>Sign out everywhere</button>
    {#if !self}
      {#if u.disabled}<button class="btn" disabled={busy} onclick={() => run('enable', 'Account turned back on')}>Turn account back on</button>
      {:else}<button class="btn danger" disabled={busy} onclick={() => run('disable', 'Account disabled', `Disable @${u.username}? They're signed out and can't sign in. Their data stays.`)}>Disable account</button>{/if}
      {#if u.isAdmin}<button class="btn ghost" disabled={busy} onclick={() => run('remove-admin', 'No longer an admin')}>Remove admin</button>
      {:else}<button class="btn ghost" disabled={busy} onclick={() => run('make-admin', 'Now an admin', `Make @${u.username} an admin? Admins see everyone's numbers and can view the app as anyone.`)}>Make admin</button>{/if}
    {/if}
  </div>
  {#if temp}
    <p class="temp">New password for @{u.username}: <code>{temp}</code>. It's shown once. Send it to them privately; they can change it in Settings.</p>
  {/if}
  <p class="faint small">"View as" shows you the app exactly as they see it, until you press Stop at the top. Anything you change there changes their data. Starting and stopping is noted in the admin log.</p>
</section>

{#if u.problems.length}
  <section class="panel warn">
    <h2>Problems</h2>
    <ul>{#each u.problems as p}<li>{p}</li>{/each}</ul>
  </section>
{/if}

<section class="panel">
  <h2>This month</h2>
  <dl class="nums">
    <div><dt>Dials</dt><dd>{u.month.dials}</dd></div>
    <div><dt>Booked</dt><dd>{u.month.booked}</dd></div>
    <div><dt>Calls</dt><dd>{u.month.calls}</dd></div>
    <div><dt>No-shows</dt><dd>{u.month.noShows}</dd></div>
    <div><dt>Closed</dt><dd>{u.month.closed}</dd></div>
    <div><dt>Cash</dt><dd>{money(u.month.cash)}</dd></div>
    <div><dt>Recordings stored</dt><dd>{(u.usage.storage / 1024 ** 3).toFixed(1)} GB{u.usage.storageLimit ? ` of ${Math.round(u.usage.storageLimit / 1024 ** 3)}` : ''}</dd></div>
    <div><dt>Transcribed this month</dt><dd>{(u.usage.transcribed / 3600).toFixed(1)} h{u.usage.transcribeLimit ? ` of ${Math.round(u.usage.transcribeLimit / 3600)}` : ''}</dd></div>
  </dl>
</section>

<section class="panel">
  <h2>Offers</h2>
  {#if u.offerList.length}
    <ul class="rows">
      {#each u.offerList as o (o.id)}
        <li><b>{o.name}</b>{o.archived ? ' (archived)' : ''} <span class="faint small">{o.roles.replace(/,/g, ', ')} · {o.leads} leads · {o.calls} calls</span></li>
      {/each}
    </ul>
  {:else}<p class="faint">No offers yet.</p>{/if}
</section>

<section class="panel">
  <h2>Connections</h2>
  <ul class="rows">
    {#each u.mailboxes as m}
      <li><b>{m.email}</b> <span class="faint small">{m.calendar ? 'email and calendar' : 'email'} · checked {when(m.syncedAt)}</span>{#if m.error}<span class="bad small">{m.error}</span>{/if}</li>
    {:else}<li class="faint">No Google account connected.</li>{/each}
    {#each u.forms as f}
      <li><b>Form: {f.name || f.id}</b> <span class="faint small">checked {when(f.checked_at)}</span>{#if f.error}<span class="bad small">{f.error}</span>{/if}</li>
    {/each}
    <li><b>Fathom</b> <span class="faint small">{u.connected.fathom ? 'connected' : 'not connected'}</span></li>
    <li><b>Last sync</b> <span class="faint small">{when(u.lastSync)}</span></li>
  </ul>
</section>

<section class="panel">
  <h2>Devices</h2>
  <ul class="rows">
    {#each u.sessions as s}<li><b>{s.device || 'Unknown device'}</b> <span class="faint small">signed in {when(s.created_at)} · last used {when(s.last_seen)}</span></li>
    {:else}<li class="faint">Not signed in anywhere.</li>{/each}
  </ul>
</section>

<section class="panel">
  <h2>Their recent errors</h2>
  <ul class="rows">
    {#each u.errors as e}<li><span class="faint small">{when(e.at)} · {e.path}</span> {e.message}</li>
    {:else}<li class="faint">None.</li>{/each}
  </ul>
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
    margin: 0 0 12px;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .btn.danger {
    color: var(--red);
  }
  .temp {
    margin: 14px 0 0;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--yellow-soft, #fff4d6);
  }
  .temp code {
    font-size: 15px;
    font-weight: 700;
    user-select: all;
  }
  .small {
    font-size: 12.5px;
  }
  .faint.small {
    margin-top: 12px;
  }
  .warn {
    border-left: 4px solid var(--red);
  }
  .warn ul {
    margin: 0;
    padding-left: 18px;
  }
  .nums {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
    gap: 12px;
    margin: 0;
  }
  .nums dt {
    font-size: 12.5px;
    color: var(--ink-3);
  }
  .nums dd {
    margin: 2px 0 0;
    font-size: 22px;
    font-weight: 750;
    font-variant-numeric: tabular-nums;
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
    font-size: 14px;
  }
  .rows li {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    align-items: baseline;
  }
  .bad {
    color: var(--red);
    font-weight: 600;
  }
  @media (max-width: 560px) {
    .panel {
      padding: 16px;
    }
  }
</style>
