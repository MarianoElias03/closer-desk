<script>
  import { fade, fly } from 'svelte/transition';
  import { invalidateAll } from '$app/navigation';
  import Icon from '$lib/components/Icon.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { ask } from '$lib/confirm.svelte.js';

  let { data } = $props();
  let plugins = $state(data.plugins);
  $effect(() => {
    plugins = data.plugins;
  });
  let filter = $state('all');
  let q = $state('');
  let open = $state(null); // the plugin whose panel is open
  let fields = $state({});
  let busy = $state(false);
  let hookUrl = $state(null);

  const ORDER = ['Calling and texts', 'Messaging', 'Payments', 'Email and calendar', 'Recordings', 'Forms'];
  const ICON = { 'Calling and texts': 'phone', Messaging: 'chat', Payments: 'dollar', 'Email and calendar': 'mail', Recordings: 'record', Forms: 'list' };
  const shown = $derived(
    plugins.filter((p) => (filter === 'all' || (filter === 'on' ? p.installed : p.category === filter)) && (!q.trim() || (p.name + ' ' + p.blurb).toLowerCase().includes(q.trim().toLowerCase())))
  );
  const groups = $derived(ORDER.map((c) => ({ c, items: shown.filter((p) => p.category === c) })).filter((g) => g.items.length));
  const phoneOn = $derived(plugins.find((p) => p.kind === 'phone' && p.installed));

  function openPanel(p) {
    open = p;
    fields = Object.fromEntries(p.fields.map((f) => [f.key, '']));
    hookUrl = p.hookUrl;
    rem = p.reminders ? { ...p.reminders } : null;
  }
  let rem = $state(null);
  async function saveRem() {
    const r = await fetch('/api/stripe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'reminders', reminders: rem }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.message || 'Could not save', 'error');
    rem = j.reminders;
    toast('Reminders saved');
  }
  const close = () => (open = null);

  async function install(e) {
    e.preventDefault();
    const p = open;
    if (p.kind === 'phone' && phoneOn && phoneOn.key !== p.key && !(await ask(`${p.name} replaces ${phoneOn.name}. Calls and texts kept from ${phoneOn.name} are removed from Closer Desk.`, { title: `Switch to ${p.name}?`, yes: `Use ${p.name}`, no: 'Cancel', danger: false })))
      return;
    busy = true;
    try {
      const r = await fetch('/api/integrations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: p.key, fields }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not connect');
      plugins = j.plugins;
      open = plugins.find((x) => x.key === p.key);
      hookUrl = j.hookUrl;
      fields = Object.fromEntries(p.fields.map((f) => [f.key, '']));
      toast(`${p.name} added${j.account ? ` (${j.account})` : ''}`);
      await invalidateAll();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }
  async function remove(p) {
    if (!(await ask(`Closer Desk forgets your ${p.name} keys and deletes the calls and texts it kept from it. Calls already on your leads' history stay.`, { title: `Remove ${p.name}?`, yes: 'Remove', no: 'Keep it' }))) return;
    busy = true;
    const r = await fetch(`/api/integrations?key=${p.key}`, { method: 'DELETE' });
    busy = false;
    if (!r.ok) return toast('Could not remove it', 'error');
    plugins = (await r.json()).plugins;
    open = null;
    toast(`${p.name} removed`);
    await invalidateAll();
  }
  async function copy(t) {
    try {
      await navigator.clipboard.writeText(t);
      toast('Copied');
    } catch {
      toast('Select the address and copy it', 'error');
    }
  }
</script>

<svelte:head><title>Integrations · Closer Desk</title></svelte:head>

<header class="top">
  <h1>Integrations</h1>
  <p class="muted">Add the tools you already use. Each one is switched on for your account only.</p>
</header>

<div class="bar">
  <input type="search" bind:value={q} placeholder="Search integrations" aria-label="Search integrations" />
  <div class="chips" role="tablist" aria-label="Filter">
    {#each [['all', 'All'], ['on', 'Added'], ...ORDER.map((c) => [c, c])] as [k, label]}
      <button role="tab" class="chip" class:on={filter === k} aria-selected={filter === k} onclick={() => (filter = k)}>{label}</button>
    {/each}
  </div>
</div>

{#each groups as g (g.c)}
  <section class="group">
    <h2><Icon name={ICON[g.c]} size={18} />{g.c}</h2>
    {#if g.c === 'Calling and texts'}<p class="faint small sub">One phone system at a time. Its Call buttons and texts work everywhere in Closer Desk.</p>{/if}
    <ul class="grid">
      {#each g.items as p (p.key)}
        <li class="panel card" class:installed={p.installed}>
          <div class="head">
            <span class="logo" aria-hidden="true">{p.name.slice(0, 1)}</span>
            <div class="nm">
              <strong>{p.name}</strong>
              {#if p.installed}<span class="on-tag"><Icon name="check" size={12} />Added{p.account ? ` · ${p.account}` : ''}</span>{/if}
            </div>
          </div>
          <p class="blurb">{p.blurb}</p>
          <ul class="caps">{#each p.caps as c}<li>{c}</li>{/each}</ul>
          <div class="foot">
            {#if p.unavailable}
              <span class="faint small">{p.unavailable}</span>
            {:else if p.kind === 'phone' || p.kind === 'stripe'}
              <button class="btn small" class:primary={!p.installed} onclick={() => openPanel(p)}>{#if p.installed}<Icon name="settings" size={14} />Manage{:else}<Icon name="plus" size={14} />Add{/if}</button>
            {:else}
              <a class="btn small" class:primary={!p.installed} href={p.href}>{#if p.installed}<Icon name="settings" size={14} />{:else}<Icon name="plus" size={14} />{/if}{p.action}</a>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  </section>
{:else}
  <p class="faint">Nothing matches.</p>
{/each}

{#if open}
  <button class="scrim" aria-label="Close" onclick={close} transition:fade={{ duration: 150 }}></button>
  <div class="sheet" role="dialog" aria-modal="true" aria-label={open.name} transition:fly={{ x: 420, duration: 220 }}>
    <header class="sh">
      <h2><span class="logo" aria-hidden="true">{open.name.slice(0, 1)}</span>{open.name}</h2>
      <button class="btn small ghost" onclick={close} aria-label="Close"><Icon name="x" size={16} /></button>
    </header>
    <p class="muted">{open.blurb}</p>
    {#if open.installed}
      <p class="ok"><Icon name="check" size={15} />Added{open.account ? ` as ${open.account}` : ''}.</p>
    {/if}
    {#if hookUrl}
      <div class="hook">
        <strong>One more step</strong>
        <p class="muted small">{open.webhookHelp}</p>
        <div class="copyrow">
          <input readonly value={hookUrl} aria-label="Webhook address" onfocus={(e) => e.currentTarget.select()} />
          <button class="btn small" onclick={() => copy(hookUrl)}>Copy</button>
        </div>
        <p class="faint small">Keep this address private: it's how {open.name} proves it's them.</p>
      </div>
    {/if}
    {#if open.fields.length}
      <form class="fields" onsubmit={install}>
        <p class="muted small">{open.help}</p>
        {#each open.fields as f (f.key)}
          <label class="field">{f.label}
            <input type={f.secret ? 'password' : 'text'} autocomplete="off" bind:value={fields[f.key]} placeholder={open.installed ? (f.secret ? 'Saved. Paste a new one to replace it' : 'Saved. Type to change it') : f.optional ? f.placeholder || 'Optional' : ''} required={!open.installed && !f.optional} />
          </label>
        {/each}
        <button class="btn primary" disabled={busy}>{busy ? 'Checking…' : open.installed ? 'Save and reconnect' : `Add ${open.name}`}</button>
      </form>
    {:else}
      <p class="muted small">{open.help}</p>
      {#if !open.installed}<button class="btn primary" disabled={busy} onclick={install}>Add {open.name}</button>{/if}
    {/if}
    {#if open.key === 'stripe' && open.installed && rem}
      <form class="fields rem" onsubmit={(e) => (e.preventDefault(), saveRem())}>
        <strong>Payment reminders</strong>
        <label class="check"><input type="checkbox" bind:checked={rem.on} />Chase unpaid links and invoices automatically</label>
        <div class="remrow">
          <label class="field">First after (days)<input type="number" min="1" max="60" bind:value={rem.after} /></label>
          <label class="field">Then every (days)<input type="number" min="1" max="60" bind:value={rem.every} /></label>
          <label class="field">At most<input type="number" min="1" max="10" bind:value={rem.max} /></label>
        </div>
        <label class="field">Send by
          <select bind:value={rem.channel}><option value="email">Email (the offer's account)</option><option value="sms">Text (your phone system)</option></select>
        </label>
        <button class="btn small">Save reminders</button>
      </form>
    {/if}
    {#if open.installed}
      <button class="btn danger small rm" disabled={busy} onclick={() => remove(open)}><Icon name="trash" size={14} />Remove {open.name}</button>
    {/if}
  </div>
{/if}

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    margin-bottom: 18px;
  }
  .bar input {
    flex: 1 1 220px;
    min-width: 0;
    padding: 9px 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--raised);
    color: var(--ink);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chip {
    padding: 6px 12px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--surface);
    font-size: 13px;
    font-weight: 600;
  }
  .chip.on {
    background: var(--ink);
    color: var(--surface);
    border-color: var(--ink);
  }
  .group {
    margin-bottom: 26px;
  }
  .group h2 {
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 18px;
    margin: 0 0 4px;
  }
  .sub {
    margin: 0 0 10px;
  }
  .grid {
    list-style: none;
    margin: 10px 0 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
    gap: 14px;
  }
  .card {
    padding: 16px;
    display: grid;
    gap: 10px;
    align-content: start;
    grid-template-rows: auto 1fr auto auto;
  }
  .card.installed {
    border-color: color-mix(in srgb, var(--green) 45%, var(--line-2));
  }
  .head {
    display: flex;
    gap: 10px;
    align-items: center;
  }
  .logo {
    flex: none;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    display: grid;
    place-items: center;
    font-weight: 800;
    font-size: 17px;
    background: var(--blue-soft);
    color: var(--blue);
  }
  .nm {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .on-tag {
    display: inline-flex;
    gap: 4px;
    align-items: center;
    font-size: 12px;
    font-weight: 600;
    color: var(--green);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .blurb {
    margin: 0;
    font-size: 14px;
    color: var(--ink-2);
    line-height: 1.45;
  }
  .caps {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .caps li {
    font-size: 12px;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--iron-soft);
    color: var(--ink-2);
  }
  .foot .btn {
    display: inline-flex;
    gap: 6px;
    align-items: center;
  }
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 60;
    border: 0;
    padding: 0;
    background: rgb(10 15 30 / 0.35);
    cursor: default;
  }
  .sheet {
    position: fixed;
    z-index: 61;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(480px, 100vw);
    overflow-y: auto;
    overflow-x: hidden;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: 14px;
    padding: 18px 20px 28px;
    background: var(--surface);
    border-left: 1px solid var(--line);
    box-shadow: -12px 0 32px rgb(10 15 30 / 0.12);
  }
  .sh {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .sh h2 {
    display: flex;
    gap: 10px;
    align-items: center;
    margin: 0;
  }
  .sheet p {
    margin: 0;
  }
  .ok {
    display: flex;
    gap: 6px;
    align-items: center;
    color: var(--green);
    font-weight: 600;
  }
  .fields {
    display: grid;
    gap: 12px;
  }
  .fields .btn {
    justify-self: start;
  }
  .hook {
    display: grid;
    gap: 8px;
    padding: 12px;
    border-radius: var(--r-ctl);
    background: var(--yellow-soft);
  }
  .copyrow {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px;
  }
  .copyrow input {
    min-width: 0;
    padding: 7px 9px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--raised);
    color: var(--ink);
    font-size: 12.5px;
  }
  .rem {
    padding: 12px;
    border-radius: var(--r-ctl);
    background: var(--raised);
    border: 1px solid var(--line-2);
  }
  .remrow {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .rm {
    justify-self: start;
    display: inline-flex;
    gap: 6px;
    align-items: center;
    margin-top: 6px;
  }
  .small {
    font-size: 13px;
  }
</style>
