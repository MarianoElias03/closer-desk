<script>
  // Setting up a new account, one step at a time: who you are, your first offer, then the tour (or skip it).
  // Nothing else in the app opens until the first two are done.
  import Icon from '$lib/components/Icon.svelte';
  import AuthCard from '$lib/components/AuthCard.svelte';
  import UsernameField from '$lib/components/UsernameField.svelte';
  import { signOut } from '$lib/signOut.js';

  let { data } = $props();
  let step = $state(!data.me.done ? 'you' : !data.hasOffer ? 'offer' : 'tour');
  let first = $state(data.me.first);
  let last = $state(data.me.last);
  let handle = $state(data.me.username);
  let handleOk = $state(false);
  let offer = $state({ name: '', industry: '', roles: ['closing'] });
  let busy = $state(false);
  let err = $state('');
  const STEPS = [
    ['you', 'You'],
    ['offer', 'Your offer'],
    ['tour', 'Tour']
  ];
  const ROLES = [
    ['dm', 'DM setting', 'Booking calls from Instagram and other DMs'],
    ['sdr', 'Dialling', 'Cold calling a list and booking calls'],
    ['closing', 'Closing', 'Taking the booked sales calls']
  ];

  async function post(body) {
    busy = true;
    err = '';
    try {
      const r = await fetch('/api/onboarding', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'That did not work');
      return j;
    } catch (e) {
      err = e.message;
      return null;
    } finally {
      busy = false;
    }
  }
  async function saveYou(e) {
    e.preventDefault();
    if (!handleOk) return (err = 'Pick a username that is free');
    if (!(await post({ action: 'identity', first, last, username: handle }))) return;
    step = data.hasOffer ? 'tour' : 'offer';
  }
  async function saveOffer(e) {
    e.preventDefault();
    if (!offer.roles.length) return (err = 'Pick at least one');
    if (!(await post({ action: 'offer', ...offer }))) return;
    step = 'tour';
  }
  const toggle = (k) => (offer.roles = offer.roles.includes(k) ? offer.roles.filter((x) => x !== k) : [...offer.roles, k]);
  // a full load, so the app starts with your new offer open
  const go = (tour) => (location.href = tour ? '/dashboard?tour=1' : '/dashboard');
</script>

<svelte:head><title>Welcome · Closer Desk</title></svelte:head>

<AuthCard>
  <ol class="steps" aria-label="Setting up">
    {#each STEPS as [k, label], i (k)}
      <li class:on={step === k} class:done={STEPS.findIndex((s) => s[0] === step) > i}>
        <span class="n">{#if STEPS.findIndex((s) => s[0] === step) > i}<Icon name="check" size={12} />{:else}{i + 1}{/if}</span>{label}
      </li>
    {/each}
  </ol>

  {#if step === 'you'}
    <h1>Welcome to Closer Desk</h1>
    <p class="muted">First, who you are. Your username is public: it's how people find you. Only people in a team with you see your name, and they can search for you by it.</p>
    <form onsubmit={saveYou}>
      <div class="names">
        <label class="field">First name<input bind:value={first} autocomplete="given-name" maxlength="40" required /></label>
        <label class="field">Last name<input bind:value={last} autocomplete="family-name" maxlength="40" required /></label>
      </div>
      <UsernameField bind:value={handle} bind:ok={handleOk} current={data.me.done ? data.me.username : ''} />
      <p class="faint small">You can also sign in with your username.</p>
      {#if err}<p class="err" role="alert"><Icon name="x" size={14} />{err}</p>{/if}
      <button class="btn primary wide" disabled={busy}>{busy ? 'One moment' : 'Continue'}</button>
    </form>
  {:else if step === 'offer'}
    <h1>Your first offer</h1>
    <p class="muted">An offer is what you're selling, like a coaching program or a service. Each one keeps its own leads, calls and numbers, and you can add more later.</p>
    {#if data.teams.length}<p class="faint small">You're in {data.teams.join(', ')}. If it's an organisation, its offer is added for you once you join through their link.</p>{/if}
    <form onsubmit={saveOffer}>
      <label class="field">Offer name<input bind:value={offer.name} maxlength="80" required placeholder="e.g. 12-Week Coaching" /></label>
      <label class="field">Industry <span class="faint">(optional)</span><input bind:value={offer.industry} maxlength="60" placeholder="e.g. Fitness" /></label>
      <fieldset class="roles">
        <legend>What do you do on it?</legend>
        {#each ROLES as [k, label, hint] (k)}
          <label class:on={offer.roles.includes(k)}>
            <input type="checkbox" checked={offer.roles.includes(k)} onchange={() => toggle(k)} />
            <span><b>{label}</b><small>{hint}</small></span>
          </label>
        {/each}
      </fieldset>
      {#if err}<p class="err" role="alert"><Icon name="x" size={14} />{err}</p>{/if}
      <button class="btn primary wide" disabled={busy || !offer.name.trim()}>{busy ? 'One moment' : 'Create offer'}</button>
    </form>
  {:else}
    <h1>You're set up</h1>
    <p class="muted">Want a quick look around? The tour shows where everything is in about a minute. You can take it again any time from Settings.</p>
    <div class="acts">
      <button class="btn primary wide" onclick={() => go(true)}><Icon name="spark" size={16} />Take the tour</button>
      <button class="btn wide" onclick={() => go(false)}>Skip for now</button>
    </div>
  {/if}

  <p class="out faint small">Signed in as {data.email || data.me.username}. <button class="linkbtn" onclick={signOut}>Sign out</button></p>
</AuthCard>

<style>
  .steps {
    list-style: none;
    margin: 0 0 18px;
    padding: 0;
    display: flex;
    gap: 14px;
    flex-wrap: wrap;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-3);
  }
  .steps li {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .steps li.on {
    color: var(--ink);
  }
  .steps li.done {
    color: var(--green);
  }
  .n {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    border: 1.5px solid currentColor;
    font-size: 11px;
  }
  .steps li.on .n {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--chalk);
  }
  form {
    display: grid;
    gap: 12px;
    margin-top: 14px;
  }
  .names {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .roles {
    border: 0;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .roles legend {
    font-size: 13px;
    font-weight: 600;
    margin-bottom: 6px;
  }
  .roles label {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 10px 12px;
    border: 1.5px solid var(--line);
    border-radius: 10px;
    cursor: pointer;
  }
  .roles label.on {
    border-color: var(--blue);
    background: var(--blue-soft);
  }
  .roles span {
    display: grid;
    gap: 2px;
  }
  .roles small {
    font-size: 12.5px;
    color: var(--ink-2);
  }
  .roles input {
    margin-top: 3px;
  }
  .acts {
    display: grid;
    gap: 8px;
    margin-top: 16px;
  }
  .err {
    display: flex;
    gap: 6px;
    align-items: center;
    margin: 0;
    color: var(--red);
    font-size: 14px;
  }
  .out {
    margin: 18px 0 0;
    text-align: center;
  }
  .linkbtn {
    border: 0;
    background: none;
    padding: 0;
    font: inherit;
    color: var(--blue);
    text-decoration: underline;
    cursor: pointer;
  }
</style>
