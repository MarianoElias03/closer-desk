<script>
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { goto, invalidateAll } from '$app/navigation';
  import Icon from '$lib/components/Icon.svelte';
  import IgThread from '$lib/components/IgThread.svelte';
  import SmsThread from '$lib/components/SmsThread.svelte';
  import { e164 } from '$lib/phone.svelte.js';
  import { toast } from '$lib/toast.svelte.js';
  import { ask } from '$lib/confirm.svelte.js';
  import { relative } from '$lib/fmt.js';

  let { data } = $props();
  let list = $state(data.threads);
  let busy = $state(false);
  let q = $state('');
  $effect(() => {
    list = data.threads;
  });

  const tab = $derived(data.tab);
  let sms = $state(data.sms);
  $effect(() => {
    sms = data.sms;
  });
  const smsPeer = $derived(tab === 'sms' ? page.url.searchParams.get('with') : null);
  const smsCurrent = $derived(sms.find((t) => t.peer === smsPeer) || null);
  const smsShown = $derived(q.trim() ? sms.filter((t) => (t.name + ' ' + t.peer + ' ' + t.lastText).toLowerCase().includes(q.trim().toLowerCase())) : sms);
  const smsUnread = $derived(sms.filter((t) => t.unread).length);
  const igUnread = $derived(list.filter((t) => t.unread).length);
  const both = $derived(data.texts && (data.status.configured || data.status.connected));
  async function refreshSms() {
    const r = await fetch('/api/phone');
    if (r.ok) sms = (await r.json()).threads;
  }
  function newText() {
    const n = e164(prompt('Phone number to text') || '');
    if (n) goto(`/inbox?tab=sms&with=${encodeURIComponent(n)}`, { noScroll: true });
  }
  const openPeer = $derived(tab === 'instagram' ? page.url.searchParams.get('with') : null);
  const current = $derived(list.find((t) => t.peer === openPeer) || null);
  const shown = $derived(q.trim() ? list.filter((t) => (t.handle + ' ' + t.lastText).toLowerCase().includes(q.trim().toLowerCase())) : list);

  async function refreshList() {
    const r = await fetch('/api/instagram');
    if (r.ok) list = (await r.json()).threads;
  }
  onMount(() => {
    const err = page.url.searchParams.get('ig_error');
    if (err) toast(err, 'error');
    if (page.url.searchParams.get('ig') === 'connected') {
      toast(`Instagram connected${page.url.searchParams.get('as') ? ` as @${page.url.searchParams.get('as')}` : ''}. Recent conversations are coming in.`);
      setTimeout(refreshList, 4000);
    }
    if (err || page.url.searchParams.get('ig')) goto('/inbox', { replaceState: true, noScroll: true });
    const i = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (data.status.connected) refreshList();
      if (data.texts) refreshSms();
    }, 15000);
    return () => clearInterval(i);
  });

  async function pull() {
    busy = true;
    try {
      const r = await fetch('/api/instagram', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'refresh' }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not refresh');
      toast(j.added ? `${j.added} message${j.added === 1 ? '' : 's'} brought in` : 'Up to date');
      await refreshList();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      busy = false;
    }
  }
  async function disconnect(a = { igId: data.status.igId, username: data.status.username }) {
    if (!(await ask(`Closer Desk forgets @${a.username} and deletes its conversations and Instagram automations. Nothing changes on Instagram itself.`, { title: `Disconnect @${a.username}?`, yes: 'Disconnect', no: 'Keep it' }))) return;
    await fetch(`/api/instagram?ig=${encodeURIComponent(a.igId)}`, { method: 'DELETE' });
    toast(`@${a.username} disconnected`);
    await invalidateAll();
  }
  // "Keep sharing" hides the notice for this offer on this device
  let keepShared = $state(false);
  $effect(() => {
    try {
      keepShared = localStorage.getItem(`closer.igShared.${data.offerId}`) === '1';
    } catch {
      keepShared = false;
    }
  });
  function keepSharing() {
    keepShared = true;
    try {
      localStorage.setItem(`closer.igShared.${data.offerId}`, '1');
    } catch {}
  }
  // which offer each Instagram account is on
  let managing = $state(false);
  const offerName = (id) => (id == null ? 'Every other offer' : data.offers.find((o) => o.id === id)?.name || 'An archived offer');
  async function assign(a, offerId) {
    const r = await fetch('/api/instagram', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'assign', igId: a.igId, offerId }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.message || 'Could not move it', 'error');
    toast(`@${a.username} is now on ${offerName(offerId)}`);
    await invalidateAll();
  }
  async function addLead(t) {
    const r = await fetch('/api/dm/leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ handle: t.handle, date: page.data.today }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.message || 'Could not add the lead', 'error');
    toast(`${t.handle} added as a lead`);
    await refreshList();
  }
  // the nav's unread bubble comes from the layout: refresh it after a conversation is opened
  $effect(() => {
    if (!openPeer && !smsPeer) return;
    const t = setTimeout(() => invalidateAll(), 800);
    return () => clearTimeout(t);
  });
  // "Not a lead": automations, follow-ups and auto-adding leave them alone
  async function notLead(t) {
    const r = await fetch('/api/instagram/thread', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ peer: t.peer, notLead: !t.notLead }) });
    if (!r.ok) return toast('Could not change it', 'error');
    toast(t.notLead ? `${t.handle || 'They'} can get automations again` : `${t.handle || 'They'} marked not a lead: no automations or follow-ups`);
    await refreshList();
  }
  const openSms = (peer) => goto(`/inbox?tab=sms&with=${encodeURIComponent(peer)}`, { noScroll: true, keepFocus: true });
  const open = (peer) => goto(`/inbox?with=${encodeURIComponent(peer)}`, { noScroll: true, keepFocus: true });
</script>

<svelte:head><title>Inbox · Closer Desk</title></svelte:head>

<header class="top">
  <h1>Inbox</h1>
  {#if tab === 'sms'}
    <p class="muted">Texts to and from your {data.phone?.name} number. New ones arrive by themselves.</p>
  {:else if data.status.connected}
    <p class="muted">Instagram messages to <b>@{data.status.username}</b>{data.status.accounts.length > 1 ? `, the account for ${data.offerName}` : ''}. New ones arrive by themselves. <button class="linkish blue" onclick={() => (managing = !managing)}>{managing ? 'Done' : data.status.accounts.length > 1 ? 'Accounts and offers' : 'Add an account for another offer'}</button></p>
  {:else}
    <p class="muted">Read and answer your Instagram DMs here, next to your leads.</p>
  {/if}
</header>

{#snippet accountList()}
  <ul class="accts">
    {#each data.status.accounts as a (a.igId)}
      <li>
        <strong>@{a.username}</strong>
        <label class="sel"><span class="sr-only">Offer for @{a.username}</span>
          <select value={a.offerId ?? ''} onchange={(e) => assign(a, e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}>
            <option value="">Every other offer</option>
            {#each data.offers as o}<option value={o.id}>{o.name}</option>{/each}
          </select>
        </label>
        <button class="linkish" onclick={() => disconnect(a)}>Disconnect</button>
      </li>
    {/each}
  </ul>
{/snippet}

{#if data.status.connected && data.status.shared && !managing && tab === 'instagram' && !keepShared}
  <section class="panel shared">
    <p><b>{data.offerName}</b> is using <b>@{data.status.username}</b>, shared with your other offers that don't have their own account.</p>
    <div class="acts">
      {#if data.status.configured}<a class="btn small primary" href="/api/instagram/connect" data-sveltekit-reload><Icon name="plus" size={14} />Connect a separate account for {data.offerName}</a>{/if}
      <button class="btn small" onclick={() => assign({ igId: data.status.igId, username: data.status.username }, data.offerId)}>Use @{data.status.username} only for {data.offerName}</button>
      <button class="btn small ghost" onclick={keepSharing}>Keep sharing</button>
    </div>
    <p class="faint small">In the Facebook window, pick the other Instagram account. If it doesn't ask, choose "Edit settings" there to pick a different one.</p>
  </section>
{/if}

{#if managing && data.status.connected}
  <section class="panel manage">
    <h2>Instagram accounts</h2>
    <p class="muted small">Each offer uses its own account. "Every other offer" is used by offers that don't have one.</p>
    {@render accountList()}
    {#if data.status.configured}<a class="btn small" href="/api/instagram/connect" data-sveltekit-reload><Icon name="plus" size={14} />Connect an account for {data.offerName}</a>{/if}
    <p class="faint small">When Facebook asks, pick the Instagram account you want for {data.offerName}. The account needs to be in your business portfolio first.</p>
  </section>
{/if}

{#if both}
  <div class="tabs" role="tablist" aria-label="Inbox">
    <a role="tab" href="/inbox" class:on={tab === 'instagram'} aria-selected={tab === 'instagram'}><Icon name="chat" size={15} />Instagram{#if igUnread}<span class="nb">{igUnread}</span>{/if}</a>
    <a role="tab" href="/inbox?tab=sms" class:on={tab === 'sms'} aria-selected={tab === 'sms'}><Icon name="phone" size={15} />Texts{#if smsUnread}<span class="nb">{smsUnread}</span>{/if}</a>
  </div>
{/if}

{#if tab === 'sms'}
  <div class="inbox" class:has-open={!!smsPeer}>
    <section class="panel side">
      <div class="side-head">
        <input type="search" bind:value={q} placeholder="Search texts" aria-label="Search texts" />
        <button class="btn small" onclick={newText} title="Text a number"><Icon name="plus" size={15} /></button>
      </div>
      <ul class="threads">
        {#each smsShown as t (t.peer)}
          <li>
            <button class="t" class:on={t.peer === smsPeer} class:unread={t.unread} onclick={() => openSms(t.peer)}>
              <span class="who">{t.name}{#if t.leadId}<span class="tag">Lead</span>{/if}</span>
              <span class="when faint">{relative(t.lastAt)}</span>
              <span class="last">{t.lastFromMe ? 'You: ' : ''}{t.lastText}</span>
              {#if t.unread}<span class="dot" aria-label="Unread"></span>{/if}
            </button>
          </li>
        {:else}
          <li class="faint empty">{q ? 'No texts match.' : 'No texts yet. Texts to your number show up here, and the + button starts one.'}</li>
        {/each}
      </ul>
      <div class="side-foot faint"><span>{data.phone?.numbers?.[0] || data.phone?.name}</span><a href="/integrations">Manage</a></div>
    </section>
    <section class="panel main">
      {#if smsPeer}
        <div class="main-head">
          <button class="btn small ghost back" onclick={() => goto('/inbox?tab=sms', { noScroll: true })} aria-label="Back to texts"><Icon name="left" size={16} /></button>
          <h2>{smsCurrent?.name || smsPeer}</h2>
          <span class="grow"></span>
          <a class="btn small ghost" href="tel:{smsPeer}"><Icon name="phone" size={14} /><span class="hide-s">Call</span></a>
          {#if smsCurrent?.leadId}<a class="btn small" href="/leads/{smsCurrent.leadId}"><Icon name="users" size={14} />Open lead</a>{/if}
        </div>
        {#key smsPeer}
          <SmsThread peer={smsPeer} onchange={refreshSms} />
        {/key}
      {:else}
        <p class="pick faint"><Icon name="phone" size={22} />Pick a conversation</p>
      {/if}
    </section>
  </div>
{:else if !data.status.connected}
  <section class="panel setup">
    <h2><Icon name="chat" size={20} />{data.status.accounts.length ? `Connect Instagram for ${data.offerName}` : 'Connect Instagram'}</h2>
    {#if data.status.accounts.length}
      <p class="muted">{data.offerName} has no Instagram account yet. Connect one for it, or put one you already have on it:</p>
      {@render accountList()}
    {/if}
    <ul class="facts">
      <li>Works with an Instagram <b>business or creator</b> account (Instagram settings, Account type and tools).</li>
      <li>Instagram only lets apps <b>reply</b>, within 24 hours of the person's last message. You can't start a conversation from here.</li>
      <li>Messages you get from then on show up here. The most recent conversations come in when you connect.</li>
    </ul>
    {#if data.status.configured}
      <a class="btn primary" href="/api/instagram/connect" data-sveltekit-reload><Icon name="link" size={16} />Connect Instagram</a>
    {:else}
      <p class="warn">Instagram isn't switched on for this site yet.{#if data.isAdmin}&nbsp;Add IG_APP_ID, IG_APP_SECRET and IG_WEBHOOK_TOKEN to the server's environment (see the README, "Instagram DMs"), then restart.{:else}&nbsp;Ask the site's admin to turn it on.{/if}</p>
    {/if}
  </section>
{:else}
  <div class="inbox" class:has-open={!!openPeer}>
    <section class="panel side">
      <div class="side-head">
        <input type="search" bind:value={q} placeholder="Search conversations" aria-label="Search conversations" />
        <button class="btn small ghost" onclick={pull} disabled={busy} title="Bring in recent conversations from Instagram" aria-label="Refresh"><span class="spin" class:on={busy}><Icon name="refresh" size={15} /></span></button>
      </div>
      <ul class="threads">
        {#each shown as t (t.peer)}
          <li>
            <button class="t" class:on={t.peer === openPeer} class:unread={t.unread} onclick={() => open(t.peer)}>
              <span class="who">{t.handle || 'Instagram user'}{#if t.notLead}<span class="tag off">Not a lead</span>{:else if t.leadId}<span class="tag">Lead</span>{/if}</span>
              <span class="when faint">{relative(t.lastAt)}</span>
              <span class="last">{t.lastFromMe ? 'You: ' : ''}{t.lastText}</span>
              {#if t.unread}<span class="dot" aria-label="Unread"></span>{/if}
            </button>
          </li>
        {:else}
          <li class="faint empty">{q ? 'No conversations match.' : 'No messages yet. When someone DMs you on Instagram it shows up here.'}</li>
        {/each}
      </ul>
      <div class="side-foot faint">
        <span>@{data.status.username}</span>
        <button class="linkish" onclick={() => disconnect()}>Disconnect</button>
      </div>
    </section>

    <section class="panel main">
      {#if openPeer}
        <div class="main-head">
          <button class="btn small ghost back" onclick={() => goto('/inbox', { noScroll: true })} aria-label="Back to conversations"><Icon name="left" size={16} /></button>
          <h2>{current?.handle || data.open?.handle || 'Conversation'}</h2>
          <span class="grow"></span>
          {#if current?.handle}
            <a class="btn small ghost" href="https://instagram.com/{current.handle.slice(1)}" target="_blank" rel="noopener"><Icon name="external" size={14} /><span class="hide-s">Profile</span></a>
          {/if}
          {#if current && !current.notLead}
            {#if current.leadId}
              <a class="btn small" href="/leads/{current.leadId}"><Icon name="users" size={14} />Open lead</a>
            {:else if current.handle}
              <button class="btn small" onclick={() => addLead(current)}><Icon name="plus" size={14} />Add as lead</button>
            {/if}
          {/if}
          {#if current}
            <button class="btn small ghost" class:on={current.notLead} onclick={() => notLead(current)} title={current.notLead ? 'Treat them as a lead again' : 'No automations, follow-ups or auto-adding for this person'}>
              <Icon name={current.notLead ? 'undo' : 'x'} size={14} /><span class="hide-s">{current.notLead ? 'Undo not a lead' : 'Not a lead'}</span>
            </button>
          {/if}
        </div>
        {#key openPeer}
          <IgThread peer={openPeer} initial={data.open?.peer === openPeer ? data.open : null} onchange={refreshList} />
        {/key}
      {:else}
        <p class="pick faint"><Icon name="chat" size={22} />Pick a conversation</p>
      {/if}
    </section>
  </div>
{/if}

<style>
  .tabs {
    display: flex;
    gap: 6px;
    margin: -4px 0 14px;
  }
  .tabs a {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    padding: 7px 14px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink-2);
    font-weight: 600;
    font-size: 14px;
    text-decoration: none;
  }
  .tabs a.on {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--surface);
  }
  .nb {
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    border-radius: 99px;
    background: var(--blue);
    color: #fff;
    font-size: 11px;
    display: inline-grid;
    place-items: center;
  }
  .shared {
    padding: 14px 16px;
    display: grid;
    gap: 10px;
    margin-bottom: 16px;
    border-color: color-mix(in srgb, var(--blue) 40%, var(--line-2));
  }
  .shared p {
    margin: 0;
  }
  .shared .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .shared .btn {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    max-width: 100%;
    white-space: normal;
    text-align: left;
    height: auto;
    min-height: 32px;
  }
  .manage {
    padding: 16px 18px;
    display: grid;
    gap: 10px;
    margin-bottom: 16px;
    justify-items: start;
  }
  .manage h2 {
    margin: 0;
    font-size: 17px;
  }
  .manage p {
    margin: 0;
  }
  .manage .btn {
    display: inline-flex;
    gap: 6px;
    align-items: center;
  }
  .accts {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
    width: 100%;
  }
  .accts li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 220px) auto;
    gap: 10px;
    align-items: center;
    padding: 8px 10px;
    border-radius: var(--r-ctl);
    background: var(--raised);
    border: 1px solid var(--line-2);
  }
  .accts strong {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .accts select {
    width: 100%;
    padding: 6px 8px;
    border-radius: var(--r-ctl);
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink);
  }
  .linkish.blue {
    color: var(--blue);
    font-size: inherit;
  }
  @media (max-width: 520px) {
    .accts li {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .accts .sel {
      grid-column: 1 / -1;
      grid-row: 2;
    }
  }
  .side-foot a {
    font-size: 13px;
  }
  .setup {
    padding: 22px;
    display: grid;
    gap: 14px;
    max-width: 680px;
  }
  .setup h2 {
    display: flex;
    gap: 8px;
    align-items: center;
    margin: 0;
  }
  .setup .btn {
    justify-self: start;
    display: inline-flex;
    gap: 8px;
    align-items: center;
  }
  .facts {
    margin: 0;
    padding-left: 18px;
    display: grid;
    gap: 6px;
    color: var(--ink-2);
  }
  .warn {
    margin: 0;
    padding: 10px 12px;
    border-radius: var(--r-ctl);
    background: var(--yellow-soft);
    color: var(--ink);
  }
  .inbox {
    display: grid;
    grid-template-columns: minmax(240px, 320px) minmax(0, 1fr);
    gap: 16px;
    height: calc(100dvh - 190px);
    min-height: 420px;
  }
  .side,
  .main {
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .side-head {
    display: flex;
    gap: 6px;
    padding: 12px;
    border-bottom: 1px solid var(--line-2);
  }
  .side-head input {
    flex: 1;
    min-width: 0;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--raised);
    color: var(--ink);
  }
  .threads {
    list-style: none;
    margin: 0;
    padding: 6px;
    overflow-y: auto;
    flex: 1;
  }
  .t {
    position: relative;
    width: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 2px 8px;
    text-align: left;
    padding: 10px 12px;
    border: 0;
    border-radius: var(--r-ctl);
    background: none;
    color: var(--ink);
  }
  .t:hover {
    background: var(--raised);
  }
  .t.on {
    background: var(--blue-soft);
  }
  .who {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .unread .who,
  .unread .last {
    font-weight: 700;
    color: var(--ink);
  }
  .when {
    font-size: 12px;
  }
  .last {
    grid-column: 1 / -1;
    font-size: 13.5px;
    color: var(--ink-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-right: 14px;
  }
  .dot {
    position: absolute;
    right: 12px;
    bottom: 14px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--blue);
  }
  .spin {
    display: inline-flex;
  }
  .spin.on {
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .tag.off {
    background: var(--iron-soft);
    color: var(--ink-3);
  }
  .tag {
    font-size: 11px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--green-soft);
    color: var(--green);
  }
  .empty {
    padding: 14px 10px;
    font-size: 14px;
  }
  .side-foot {
    display: flex;
    justify-content: space-between;
    padding: 10px 14px;
    border-top: 1px solid var(--line-2);
    font-size: 13px;
  }
  .linkish {
    border: 0;
    background: none;
    padding: 0;
    color: var(--red);
    font-size: 13px;
  }
  .main {
    padding: 14px 16px 16px;
    gap: 10px;
  }
  .main-head {
    display: flex;
    gap: 8px;
    align-items: center;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--line-2);
  }
  .main-head h2 {
    margin: 0;
    font-size: 18px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .main-head .btn {
    display: inline-flex;
    gap: 5px;
    align-items: center;
    flex: none;
  }
  .grow {
    flex: 1;
  }
  .back {
    display: none !important;
  }
  .main > :global(.ig) {
    flex: 1;
  }
  .pick {
    margin: auto;
    display: flex;
    gap: 8px;
    align-items: center;
  }
  @media (max-width: 860px) {
    .inbox {
      grid-template-columns: minmax(0, 1fr);
      height: auto;
      min-height: 0;
    }
    .side,
    .main {
      height: calc(100dvh - 330px);
      min-height: 380px;
    }
    .inbox.has-open .side,
    .inbox:not(.has-open) .main {
      display: none;
    }
    .back {
      display: inline-flex !important;
    }
    .hide-s {
      display: none;
    }
  }
</style>
