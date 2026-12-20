<script>
  import { dictate } from '$lib/dictate.js';
  import { invalidateAll, goto } from '$app/navigation';
  import { ask } from '$lib/confirm.svelte.js';
  import { page } from '$app/state';
  import Icon from '$lib/components/Icon.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { money, priceSummary } from '$lib/fmt.js';
  import { OFF as PRECALL_OFF } from '$lib/precall.js';

  let { data } = $props();

  const ROLE_OPTS = [
    { key: 'dm', label: 'DM Setting', icon: 'chat' },
    { key: 'sdr', label: 'SDR (dialling)', icon: 'phone' },
    { key: 'closing', label: 'Closing', icon: 'handshake' }
  ];
  const roleLabel = (k) => ROLE_OPTS.find((r) => r.key === k)?.label ?? k;
  function toggleRole(f, key) {
    f.roles = f.roles.includes(key) ? f.roles.filter((r) => r !== key) : ROLE_OPTS.map((r) => r.key).filter((r) => r === key || f.roles.includes(r));
  }

  const blank = () => ({ name: '', industry: data.offer.industry, services: [{ name: '', price: '' }], keywords: data.offer.keywords, notes: '', roles: ['sdr', 'closing'], scoreOn: true, precallOn: false, isPublic: false });
  // what's sent: the pre-call switch goes on the offer's setup (customise it from a lead)
  const body = (f, o) => {
    // an organisation's offer you can't change: only your own choices (the roles) go
    if (f.locked) return { roles: f.roles, isPublic: !!f.isPublic };
    const { precallOn, locked, orgName, sharedCopy, ...rest } = f;
    return { ...rest, precall: { ...(o?.precall || PRECALL_OFF), enabled: !!precallOn } };
  };
  // a service row: name and price (price can be left blank)
  const addService = (f) => (f.services = [...f.services, { name: '', price: '' }]);
  const dropService = (f, i) => (f.services = f.services.filter((_, j) => j !== i));
  let creating = $state(page.url.searchParams.has('new'));
  let draft = $state(blank());
  let editing = $state(null); // offer id
  let form = $state({});
  let saving = $state(false);

  $effect(() => {
    if (page.url.searchParams.has('new')) creating = true;
  });

  const industries = $derived([...new Set(data.offers.map((o) => o.industry).filter(Boolean))].sort());
  const active = $derived(data.offers.filter((o) => !o.archived));
  const archived = $derived(data.offers.filter((o) => o.archived));
  const c = (id) => data.counts[id] || { calls: 0, sdrDays: 0, closeDays: 0 };

  async function send(url, method, body) {
    saving = true;
    const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    saving = false;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      toast(j.message || 'Something went wrong', 'error');
      return null;
    }
    return j;
  }

  async function create(e) {
    e.preventDefault();
    if (!draft.roles.length) return toast('Pick at least one role for the offer', 'error');
    const j = await send('/api/offers', 'POST', body(draft));
    if (!j) return;
    toast(`${j.offer.name} created and opened`);
    creating = false;
    draft = blank();
    await invalidateAll();
    goto('/dashboard');
  }

  function startEdit(o) {
    editing = o.id;
    form = { locked: !!((o.org && !o.org.canEdit) || o.shared), orgName: o.org?.name || o.shared?.name || '', sharedCopy: !!o.shared, scoreOn: o.scoreOn, precallOn: o.precall?.enabled, name: o.name, industry: o.industry, services: o.services.length ? o.services.map((x) => ({ name: x.name, price: x.price ?? '' })) : [{ name: '', price: '' }], keywords: o.keywords, notes: o.notes, roles: [...o.roles], isPublic: o.isPublic };
  }
  async function save(e, o) {
    e.preventDefault();
    if (!form.roles.length) return toast('Pick at least one role for the offer', 'error');
    if (!(await send(`/api/offers/${o.id}`, 'PATCH', body(form, o)))) return;
    toast('Offer saved');
    editing = null;
    invalidateAll();
  }
  async function openIt(o) {
    if (!(await send(`/api/offers/${o.id}/open`, 'POST'))) return;
    toast(`Now on ${o.name}`);
    await invalidateAll();
  }
  // deleting for good: a loud warning, and they type the offer's name first
  async function destroy(o) {
    const sure = await ask(
      `This permanently deletes ${o.name} and everything in it: every lead and their history, every call, recording, transcript, note and review, its dialling and closing numbers, and its settings.\n\nIt can't be undone, and we can't get it back for you. Events already on your Google Calendar stay there.`,
      { title: 'Delete this offer forever?', yes: 'Delete forever', no: 'Keep it', typeToConfirm: o.name }
    );
    if (!sure) return;
    const j = await send(`/api/offers/${o.id}`, 'DELETE');
    if (!j) return;
    toast(`${o.name} is gone: ${j.leads} lead${j.leads === 1 ? '' : 's'} and ${j.calls} call${j.calls === 1 ? '' : 's'} deleted`);
    await invalidateAll();
  }
  async function setArchived(o, archived) {
    if (!(await send(`/api/offers/${o.id}`, 'PATCH', { archived }))) return;
    toast(archived ? `${o.name} archived. Its numbers stay in Overall.` : `${o.name} restored`);
    invalidateAll();
  }
</script>

<svelte:head><title>Offers · Closer Desk</title></svelte:head>

<datalist id="industries">
  {#each industries as i}<option value={i}></option>{/each}
</datalist>

{#snippet fields(f)}
  {#if f.locked}<p class="orgnote"><Icon name="shield" size={15} />{f.orgName} {f.sharedCopy ? 'shared this offer and sets' : 'sets'} its name, packages, keywords, notes, pre-call box and scoring. Only {f.sharedCopy ? 'they' : 'its owner and admins'} can change them. You choose your own roles on it.</p>{/if}
  <div class="row2" class:locked={f.locked}>
    <label class="field">Offer name<input disabled={f.locked} bind:value={f.name} required maxlength="80" placeholder="12-week coaching program" /></label>
    <label class="field">Industry<input disabled={f.locked} bind:value={f.industry} list="industries" maxlength="80" placeholder="Fitness" /></label>
  </div>
  <fieldset class="roles">
    <legend>Your role on this offer</legend>
    <div class="role-opts">
      {#each ROLE_OPTS as r}
        <label class="role" class:on={f.roles.includes(r.key)}>
          <input type="checkbox" checked={f.roles.includes(r.key)} onchange={() => toggleRole(f, r.key)} />
          <Icon name={r.icon} size={16} />{r.label}
        </label>
      {/each}
    </div>
    <p class="faint hint">Pick one or more. Each one adds its own tab for this offer.</p>
  </fieldset>
  <fieldset class="services" class:locked={f.locked} disabled={f.locked}>
    <legend>Services and prices</legend>
    {#each f.services as s, i}
      <div class="svc">
        <input bind:value={s.name} maxlength="80" placeholder={i === 0 ? 'e.g. ADHD assessment' : 'Another service'} aria-label="Service name" />
        <span class="cur"><span class="faint">$</span><input type="number" min="0" step="0.01" inputmode="decimal" bind:value={s.price} placeholder="Price" aria-label="Price (AUD)" /></span>
        <button type="button" class="btn small ghost del" onclick={() => dropService(f, i)} title="Remove this service" aria-label="Remove this service"><Icon name="trash" size={15} /></button>
      </div>
    {/each}
    <button type="button" class="btn small ghost" onclick={() => addService(f)}><Icon name="plus" size={15} />Add a service</button>
    <p class="faint hint">Each package or service you sell on this offer, with its price in AUD. Leave a price blank if it varies.</p>
  </fieldset>
  <label class="field" class:locked={f.locked}>Calendar keywords
    <input disabled={f.locked} bind:value={f.keywords} placeholder="GamePlan Call, Discovery Call" />
  </label>
  <fieldset class="roles" class:locked={f.locked} disabled={f.locked}>
    <legend>On each lead</legend>
    <label class="tick"><input type="checkbox" bind:checked={f.precallOn} />Pre-call box <span class="faint">(boxes, sums and call questions, plus the PDF and email. Customise it from a lead.)</span></label>
    <label class="tick"><input type="checkbox" bind:checked={f.scoreOn} />Prospect score</label>
  </fieldset>
  <p class="faint hint">Calendar events whose title contains one of the keywords become this offer's calls. Separate them with commas. If two offers share a keyword, new calls go to the offer you have open.</p>
  <label class="tick pub"><input type="checkbox" bind:checked={f.isPublic} /><span><b>Show on my profile</b> <span class="faint">Anyone who opens your profile sees this offer with its cash collected and close numbers. Never your leads, calls or prices. Off means only you see it.</span></span></label>
  <label class="field" class:locked={f.locked}>Notes<textarea disabled={f.locked} use:dictate bind:value={f.notes} rows="3" placeholder="Pitch, payment plans, who you're dialling for…"></textarea></label>
{/snippet}

<header class="top">
  <div>
    <h1>Offers</h1>
    <p class="muted">Each offer keeps its own dialling, closing and calls. Switch offers from the menu at the top of the sidebar; the app opens on the last one you used.</p>
  </div>
  {#if !creating}
    <button class="btn primary" onclick={() => { draft = blank(); creating = true; }}><Icon name="plus" size={16} />New offer</button>
  {/if}
</header>

{#if creating}
  <form class="panel card new" onsubmit={create}>
    <h2>New offer</h2>
    {@render fields(draft)}
    <div class="acts">
      <button class="btn primary" disabled={saving}>Create and open</button>
      <button type="button" class="btn ghost" onclick={() => (creating = false)}>Cancel</button>
    </div>
  </form>
{/if}

<div class="list">
  {#each active as o (o.id)}
    <section class="panel card" class:current={o.id === data.offer.id}>
      {#if editing === o.id}
        <form onsubmit={(e) => save(e, o)}>
          {@render fields(form)}
          <div class="acts">
            <button class="btn primary" disabled={saving}>Save</button>
            <button type="button" class="btn ghost" onclick={() => (editing = null)}>Cancel</button>
          </div>
        </form>
      {:else}
        <div class="head">
          <div>
            <h2>{o.name}{#if o.id === data.offer.id}<span class="chip t-blue now">Open now</span>{/if}{#if o.isPublic}<span class="chip t-green now" title="Shows on your profile">Public</span>{/if}{#if o.org}<span class="chip t-slate now" title={o.org.canEdit ? "You can change its details; changes reach everyone's copy" : "Set by the organisation; only its owner or admins can change the details"}>{#if !o.org.canEdit}<Icon name="lock" size={12} />{/if}{o.org.name}</span>{/if}{#if o.shared}<span class="chip t-slate now" title="Shared by {o.shared.name}; only they can change its details"><Icon name="lock" size={12} />From {o.shared.name}</span>{/if}{#if o.sharing?.copies}<span class="chip t-blue now" title="People using your offer">Shared with {o.sharing.copies}</span>{/if}</h2>
            <p class="muted meta">
              {[o.roles.map(roleLabel).join(' + '), o.industry || 'No industry set', priceSummary(o)].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div class="acts">
            {#if o.id !== data.offer.id}<button class="btn small" onclick={() => openIt(o)}>Open</button>{/if}
            <button class="btn small ghost" onclick={() => startEdit(o)}><Icon name="edit" size={15} />Edit</button>
            {#if o.sharing && !o.org}<a class="btn small ghost" href="/offers/{o.id}/shared" title="Let other closers use this offer, and see everyone's numbers on it"><Icon name="link" size={15} />{o.sharing.copies ? 'Shared' : 'Share'}</a>{/if}
            {#if active.length > 1}<button class="btn small ghost" onclick={() => setArchived(o, true)} title="Hide from the switcher. Numbers are kept."><Icon name="archive" size={15} />Archive</button>{/if}
          </div>
        </div>
        <dl class="facts">
          <div><dt>Calls</dt><dd class="num">{c(o.id).calls}</dd></div>
          <div><dt>Dialling days</dt><dd class="num">{c(o.id).sdrDays}</dd></div>
          <div><dt>Closing days</dt><dd class="num">{c(o.id).closeDays}</dd></div>
          {#if o.services.length}
            <div class="wide"><dt>Services</dt><dd><ul class="svc-list">{#each o.services as s}<li><span>{s.name}</span><b class="num">{s.price != null ? money(s.price) : 'Price varies'}</b></li>{/each}</ul></dd></div>
          {/if}
          <div class="wide"><dt>Calendar keywords</dt><dd>{o.keywords || 'None, so only calls you add by hand'}</dd></div>
        </dl>
        {#if o.notes}<p class="notes">{o.notes}</p>{/if}
      {/if}
    </section>
  {/each}
</div>

{#if archived.length}
  <h2 class="sub">Archived</h2>
  <div class="list">
    {#each archived as o (o.id)}
      <section class="panel card arch">
        <div class="head">
          <div>
            <h2>{o.name}</h2>
            <p class="muted meta">{o.industry || 'No industry set'} · {c(o.id).calls} calls · {c(o.id).sdrDays} dialling days</p>
          </div>
          <div class="acts">
            <button class="btn small" onclick={() => setArchived(o, false)}>Restore</button>
            <button class="btn small ghost danger" onclick={() => destroy(o)}><Icon name="trash" size={15} />Delete forever</button>
          </div>
        </div>
      </section>
    {/each}
  </div>
{/if}

<style>
  .pub {
    align-items: flex-start;
  }
  .pub span {
    display: grid;
    gap: 2px;
  }
  .orgnote {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    margin: 0;
    padding: 10px 12px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--blue) 9%, transparent);
    font-size: 13.5px;
  }
  .locked {
    opacity: 0.55;
    pointer-events: none;
  }
  .tick {
    display: flex;
    gap: 8px;
    align-items: baseline;
    font-size: 14px;
    font-weight: 600;
  }
  .tick .faint {
    font-weight: 400;
    font-size: 12.5px;
  }
  .services {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  .services legend {
    padding: 0;
    margin-bottom: 6px;
    font-size: 13px;
    font-weight: 600;
  }
  .svc {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 130px auto;
    gap: 8px;
    align-items: center;
  }
  .svc input {
    width: 100%;
    min-width: 0;
    font: inherit;
    font-size: 15px;
    color: var(--ink);
    background: var(--raised);
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    padding: 9px 11px;
  }
  .svc input:focus {
    outline: none;
    border-color: var(--focus);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--focus) 22%, transparent);
  }
  .cur {
    display: flex;
    gap: 4px;
    align-items: center;
  }
  .del {
    color: var(--red);
  }
  .services > .btn {
    justify-self: start;
  }
  .svc-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 2px;
  }
  .svc-list li {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    max-width: 420px;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: end;
    gap: 16px;
    margin-bottom: 22px;
  }
  .top p {
    max-width: 640px;
    margin: 6px 0 0;
  }
  .list {
    display: grid;
    gap: 14px;
    max-width: 860px;
  }
  .card {
    padding: 20px 22px;
    display: grid;
    gap: 14px;
  }
  .card.current {
    border-color: color-mix(in srgb, var(--blue) 45%, var(--line-2));
  }
  .new {
    max-width: 860px;
    margin-bottom: 18px;
  }
  .card form {
    display: grid;
    gap: 14px;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 12px;
    align-items: start;
  }
  h2 {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0;
  }
  .now {
    font-size: 11.5px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .meta {
    margin: 4px 0 0;
    font-size: 14px;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .row2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .roles {
    border: 0;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .roles legend {
    padding: 0;
    margin-bottom: 8px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }
  .role-opts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .role {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 38px;
    padding: 0 14px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: var(--raised);
    font-weight: 600;
    font-size: 14px;
    color: var(--ink-2);
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s, color 0.15s;
  }
  .role input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
  .role:hover {
    color: var(--ink);
  }
  .role.on {
    border-color: var(--blue);
    background: color-mix(in srgb, var(--blue) 12%, var(--raised));
    color: var(--ink);
  }
  .role:has(input:focus-visible) {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }
  .roles .hint {
    margin: 0;
  }
  .hint {
    margin: -6px 0 0;
    font-size: 12.5px;
  }
  .facts {
    display: grid;
    grid-template-columns: repeat(3, auto) 1fr;
    gap: 6px 28px;
    margin: 0;
  }
  .facts dt {
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-3);
  }
  .facts dd {
    margin: 2px 0 0;
    font-weight: 700;
    font-size: 15px;
  }
  .facts .wide dd {
    font-weight: 500;
    font-size: 14px;
    color: var(--ink-2);
  }
  .notes {
    margin: 0;
    white-space: pre-wrap;
    font-size: 14px;
    color: var(--ink-2);
  }
  .sub {
    margin: 30px 0 12px;
    font-size: 15px;
    color: var(--ink-2);
  }
  .arch {
    opacity: 0.8;
  }
  @media (max-width: 700px) {
    .row2 {
      grid-template-columns: 1fr;
    }
    .facts {
      grid-template-columns: repeat(3, 1fr);
    }
    .facts .wide {
      grid-column: 1 / -1;
    }
  }
</style>
