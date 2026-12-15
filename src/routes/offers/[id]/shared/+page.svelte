<script>
  // A shared offer: everyone's numbers on it together (the owner, and people they let see them). The
  // owner also manages the share link, the people using it, and who else may see the numbers.
  import { invalidateAll } from '$app/navigation';
  import Icon from '$lib/components/Icon.svelte';
  import ReportView from '$lib/components/ReportView.svelte';
  import { ask } from '$lib/confirm.svelte.js';
  import { toast } from '$lib/toast.svelte.js';

  let { data } = $props();
  const s = $derived(data.s);
  let link = $state('');
  let who = $state('');
  let busy = $state(false);

  async function act(body, done) {
    busy = true;
    try {
      const r = await fetch(`/api/offers/${s.id}/share`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'That did not work');
      if (done) toast(done);
      await invalidateAll();
      return j;
    } catch (e) {
      toast(e.message, 'error');
      return null;
    } finally {
      busy = false;
    }
  }
  async function makeLink() {
    if (s.link && !(await ask('Make a new link? The old one stops working. People already using the offer keep it.', { yes: 'Make a new link', danger: false }))) return;
    const j = await act({ action: 'link' });
    if (!j) return;
    link = j.link;
    try {
      await navigator.clipboard.writeText(j.link);
      toast('Link copied');
    } catch {}
  }
  async function addViewer(e) {
    e.preventDefault();
    if (!who.trim()) return;
    if (await act({ action: 'viewer', username: who, on: true }, `@${who.trim().replace(/^@/, '')} can see the numbers now`)) who = '';
  }
  async function remove(u) {
    if (await ask(`Remove @${u.username} from ${s.name}? They keep their copy and everything on it; it just stops following yours, and their numbers leave this page.`, { yes: 'Remove' }))
      await act({ action: 'remove', userId: u.id }, `@${u.username} removed`);
  }
</script>

<svelte:head><title>{s.name} (shared) · Closer Desk</title></svelte:head>

<p class="back"><a href="/offers">Offers</a></p>
<header class="top">
  <h1>{s.name}</h1>
  <p class="muted">
    {s.isOwner ? 'Your shared offer.' : `@${s.owner}'s shared offer.`} Everyone using it works from their own copy; their leads and calls stay theirs. Here are their numbers on it together.
  </p>
</header>

{#if s.isOwner}
  <div class="two">
    <section class="panel">
      <h2>Share link</h2>
      <p class="faint small">Anyone with the link can add this offer to their account. Its packages, keywords, pre-call box and scoring follow yours, and only you can change them.</p>
      <div class="row">
        <button class="btn small primary" disabled={busy} onclick={makeLink}><Icon name="link" size={14} />{s.link ? 'New link' : 'Make a link'}</button>
        {#if s.link}<button class="btn small ghost" disabled={busy} onclick={() => act({ action: 'stop' }, 'Link turned off').then(() => (link = ''))}>Turn off the link</button>{/if}
      </div>
      {#if link}<p class="linkbox"><code>{link}</code><button class="btn small" onclick={() => navigator.clipboard.writeText(link).then(() => toast('Copied'))}>Copy</button></p>
      {:else if s.link}<p class="faint small">A link is live. Make a new one to copy it again (the old one stops working).</p>{/if}
    </section>

    <section class="panel">
      <h2>Who else can see these numbers</h2>
      <p class="faint small">Let someone see this page (by their @username): a manager, a business partner, someone using the offer.</p>
      <form class="row" onsubmit={addViewer}>
        <input bind:value={who} placeholder="@username" autocapitalize="none" spellcheck="false" aria-label="Username" />
        <button class="btn small" disabled={busy || !who.trim()}>Let them see</button>
      </form>
      {#if s.viewers.length}
        <ul class="people">
          {#each s.viewers as v (v.id)}
            <li><a href="/u/{v.username}"><b>{v.name}</b> <span class="faint small">@{v.username}</span></a><button class="btn small ghost" disabled={busy} onclick={() => act({ action: 'viewer', username: v.username, on: false }, `@${v.username} can't see it any more`)}>Stop</button></li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>

  <section class="panel">
    <h2>People using it</h2>
    {#if s.users.length}
      <ul class="people">
        {#each s.users as u (u.id)}
          <li>
            <a href="/u/{u.username}"><b>{u.name}</b> <span class="faint small">@{u.username} · since {new Date(u.since).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}{u.archived ? ' · archived it' : ''}</span></a>
            <span class="acts">
              <button class="btn small ghost" disabled={busy} onclick={() => act({ action: 'viewer', username: u.username, on: !u.canSee }, u.canSee ? `@${u.username} can't see everyone's numbers now` : `@${u.username} can see everyone's numbers`)}>{u.canSee ? 'Stop showing them this' : 'Show them this page'}</button>
              <button class="btn small ghost danger" disabled={busy} onclick={() => remove(u)} aria-label="Remove @{u.username}"><Icon name="trash" size={13} /></button>
            </span>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="faint">Nobody yet. Make a link and send it to them.</p>
    {/if}
  </section>
{/if}

<ReportView r={data.r} base="/offers/{s.id}/shared" offer />

<style>
  .back {
    margin: 0 0 6px;
    font-size: 14px;
  }
  .back a::before {
    content: '← ';
  }
  .top {
    margin-bottom: 16px;
  }
  .top h1 {
    margin: 0;
  }
  .top p {
    margin: 6px 0 0;
    max-width: 70ch;
  }
  .two {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    gap: 0 16px;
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
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }
  .row input {
    flex: 1;
    min-width: 0;
    height: 34px;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--raised);
    color: var(--ink);
    font: inherit;
  }
  .linkbox {
    display: flex;
    gap: 6px;
    align-items: center;
    margin: 10px 0 0;
  }
  .linkbox code {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    padding: 6px 8px;
    border-radius: 8px;
    background: var(--iron-soft);
  }
  .people {
    list-style: none;
    margin: 10px 0 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .people li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 6px 10px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--line-2);
  }
  .people li:last-child {
    border-bottom: 0;
  }
  .people a {
    color: var(--ink);
    text-decoration: none;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .acts {
    display: inline-flex;
    gap: 4px;
  }
</style>
