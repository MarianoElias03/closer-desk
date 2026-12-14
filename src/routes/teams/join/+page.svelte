<script>
  import { goto } from '$app/navigation';
  import { toast } from '$lib/toast.svelte.js';

  let { data } = $props();
  let busy = $state(false);

  async function join() {
    busy = true;
    const r = await fetch('/api/teams', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'join', token: data.token }) });
    const j = await r.json().catch(() => ({}));
    busy = false;
    if (!r.ok) return toast(j.message || 'Could not join', 'error');
    goto(`/teams/${j.id}`);
  }
</script>

<svelte:head><title>Join a team · Closer Desk</title></svelte:head>

<section class="panel">
  {#if !data.team}
    <h1>That team link has expired</h1>
    <p class="muted">Links are replaced or run out after 30 days. Ask someone in the team for a new one.</p>
    <a class="btn" href="/teams">Go to Teams</a>
  {:else if data.already}
    <h1>You're already in {data.team.name}</h1>
    <a class="btn primary" href="/teams/{data.team.id}">Open the leaderboard</a>
  {:else}
    <h1>Join {data.team.name}?</h1>
    <p class="muted">You'll show on the team's leaderboard. Only the totals (calls, closes, cash, dials) from the offers you choose are shared, and you can leave at any time. Your leads and calls stay private, except calls you choose to put up for review.</p>
    <button class="btn primary" disabled={busy} onclick={join}>{busy ? 'Joining' : `Join ${data.team.name}`}</button>
  {/if}
</section>

<style>
  .panel {
    padding: 24px;
    max-width: 560px;
    display: grid;
    gap: 12px;
    justify-items: start;
  }
  h1 {
    margin: 0;
    font-size: 24px;
  }
  p {
    margin: 0;
  }
</style>
