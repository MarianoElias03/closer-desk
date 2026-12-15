<script>
  // Someone's shared offer: add it to your account. You get your own copy: your leads, calls and numbers
  // stay yours, and its details (packages, keywords, pre-call box, scoring) follow theirs.
  import Icon from '$lib/components/Icon.svelte';
  import AuthCard from '$lib/components/AuthCard.svelte';

  let { data } = $props();
  let busy = $state(false);
  let err = $state('');
  async function add() {
    busy = true;
    err = '';
    try {
      const r = await fetch('/api/offers/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: data.token }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not add it');
      location.href = '/dashboard'; // a full load, so the app opens on it
    } catch (e) {
      err = e.message;
      busy = false;
    }
  }
</script>

<svelte:head><title>{data.offer ? `${data.offer.name} · ` : ''}Closer Desk</title></svelte:head>

<AuthCard>
  {#if !data.offer}
    <h1>That link doesn't work</h1>
    <p class="muted">It has expired or its owner turned it off. Ask them for a new one.</p>
    <a class="btn wide" href="/dashboard">Go to Closer Desk</a>
  {:else if data.mine}
    <h1>{data.offer.name}</h1>
    <p class="muted">This is your own offer's share link. Send it to the people you want using it.</p>
    <a class="btn wide" href="/offers">Back to Offers</a>
  {:else}
    <span class="faint small">@{data.offer.owner} shared an offer with you</span>
    <h1>{data.offer.name}</h1>
    <p class="muted">{[data.offer.industry, data.offer.packages ? `${data.offer.packages} package${data.offer.packages === 1 ? '' : 's'}` : '', data.offer.users ? `${data.offer.users} ${data.offer.users === 1 ? 'person uses' : 'people use'} it` : ''].filter(Boolean).join(' · ')}</p>
    <ul class="pts">
      <li><Icon name="check" size={15} />You get your own copy to work from. Your leads, calls and numbers stay yours.</li>
      <li><Icon name="check" size={15} />Its packages, keywords, pre-call box and scoring are set by @{data.offer.owner}, and stay up to date with theirs.</li>
      <li><Icon name="check" size={15} />@{data.offer.owner} sees your totals on this offer (cash, closes, calls, dials), never your leads or calls.</li>
    </ul>
    {#if err}<p class="err" role="alert"><Icon name="x" size={14} />{err}</p>{/if}
    <button class="btn primary wide" disabled={busy} onclick={add}>{busy ? 'Adding' : 'Add to my account'}</button>
  {/if}
</AuthCard>

<style>
  h1 {
    margin: 4px 0 6px;
  }
  .pts {
    list-style: none;
    margin: 16px 0;
    padding: 0;
    display: grid;
    gap: 10px;
    font-size: 14px;
  }
  .pts li {
    display: flex;
    gap: 8px;
    align-items: flex-start;
  }
  .pts :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--green);
  }
  .err {
    display: flex;
    gap: 6px;
    align-items: center;
    color: var(--red);
    font-size: 14px;
  }
</style>
