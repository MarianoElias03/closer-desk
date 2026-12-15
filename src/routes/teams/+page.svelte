<script>
  import { goto } from '$app/navigation';
  import Icon from '$lib/components/Icon.svelte';
  import { toast } from '$lib/toast.svelte.js';

  import { page } from '$app/state';
  let { data } = $props();
  let name = $state('');
  // an organisation: a team with one of your offers that each member gets their own copy of
  let orgName = $state('');
  const myOffers = $derived((page.data.offers || []).filter((o) => !o.archived && !o.orgTeamId));
  let orgOffer = $state(null);
  async function createOrg(e) {
    e.preventDefault();
    const j = await post({ action: 'create-org', name: orgName, offerId: orgOffer ?? myOffers[0]?.id });
    if (j) goto(`/teams/${j.id}`);
  }
  let link = $state('');
  let busy = $state(false);

  async function post(body) {
    busy = true;
    try {
      const r = await fetch('/api/teams', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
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
  async function create(e) {
    e.preventDefault();
    const j = await post({ action: 'create', name });
    if (j) goto(`/teams/${j.id}`);
  }
  async function join(e) {
    e.preventDefault();
    const token = (link.match(/[?&]t=([\w-]+)/) || [])[1] || link.trim();
    const j = await post({ action: 'join', token });
    if (j) goto(`/teams/${j.id}`);
  }
</script>

<svelte:head><title>Teams · Closer Desk</title></svelte:head>

<header class="top">
  <h1>Teams</h1>
  <p class="muted">Work with other closers? A team has a leaderboard of everyone's calls, closes and cash. Only the totals from the offers you choose are shared; your leads and calls stay private, unless you put a call up for the team to review.</p>
</header>

{#if data.teams.length}
  <section class="panel">
    <h2>Your teams</h2>
    <ul class="teams">
      {#each data.teams as t (t.id)}
        <li>
          <a href="/teams/{t.id}"><Icon name={t.org ? 'layers' : 'trophy'} size={18} /><b>{t.name}</b>{#if page.data.teamsNewBy?.[t.id]}<span class="nb">{page.data.teamsNewBy[t.id]} new</span>{/if}</a>
          <span class="faint small">{t.org ? 'Organisation · ' : ''}{t.members}{t.max_members ? ` of ${t.max_members}` : ''} closer{t.members === 1 ? '' : 's'} · {t.role}</span>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<div class="two">
  <section class="panel">
    <h2>Start a team</h2>
    <p class="faint">You'll be its owner and can invite people with a link.</p>
    <form onsubmit={create}>
      <label class="field">Team name<input bind:value={name} maxlength="60" placeholder="e.g. Ascend closers" required /></label>
      <button class="btn primary" disabled={busy}><Icon name="plus" size={16} />Create team</button>
    </form>
  </section>
  <section class="panel">
    <h2>Create an organisation</h2>
    <p class="faint">A team built around one of your offers. Everyone who joins gets their own copy of it, with your packages, keywords, pre-call box and scoring, which only you and your admins can change. Their numbers on it count for the organisation; their leads and calls stay their own.</p>
    {#if myOffers.length}
      <form onsubmit={createOrg}>
        <label class="field">Organisation name<input bind:value={orgName} maxlength="60" placeholder="e.g. Simchat closers" required /></label>
        {#if myOffers.length}
          <label class="field">The offer
            <select bind:value={orgOffer}>{#each myOffers as o (o.id)}<option value={o.id}>{o.name}</option>{/each}</select>
          </label>
        {:else}
          <p class="faint">Each of your active offers is already in an organisation. <a href="/offers">Add an offer</a> to start another.</p>
        {/if}
        <button class="btn primary" disabled={busy || !myOffers.length}><Icon name="plus" size={16} />Create organisation</button>
      </form>
    {:else}<p class="faint small">You need an active offer that isn't already in an organisation.</p>{/if}
  </section>
  <section class="panel">
    <h2>Join a team</h2>
    <p class="faint">Paste the invite link someone in the team sent you.</p>
    <form onsubmit={join}>
      <label class="field">Invite link<input bind:value={link} placeholder="https://…/teams/join?t=…" required /></label>
      <button class="btn" disabled={busy}>Join</button>
    </form>
  </section>
</div>

<style>
  .nb {
    margin-left: 8px;
    font-size: 11.5px;
    font-weight: 800;
    padding: 1px 8px;
    border-radius: 99px;
    background: var(--blue);
    color: #fff;
  }
  .top {
    margin-bottom: 18px;
  }
  .top p {
    margin: 8px 0 0;
    max-width: 64ch;
  }
  .panel {
    padding: 22px;
    margin-bottom: 18px;
  }
  h2 {
    margin: 0 0 6px;
  }
  .faint {
    margin: 0 0 12px;
  }
  .small {
    font-size: 12.5px;
    margin: 0;
  }
  .teams {
    list-style: none;
    margin: 10px 0 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .teams li {
    display: flex;
    gap: 10px;
    align-items: baseline;
    flex-wrap: wrap;
  }
  .teams a {
    display: inline-flex;
    gap: 8px;
    align-items: center;
    color: inherit;
  }
  .two {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    gap: 18px;
  }
  .two .panel {
    margin: 0;
  }
  form {
    display: grid;
    gap: 12px;
    justify-items: start;
  }
  form .field {
    width: 100%;
  }
  @media (max-width: 560px) {
    .panel {
      padding: 16px;
    }
  }
</style>
