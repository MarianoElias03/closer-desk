<script>
  import { dictate } from '$lib/dictate.js';
  import { ask } from '$lib/confirm.svelte.js';
  // On a lead: the offer's pre-call box (boxes to fill in, sums worked out from them, questions for
  // the call), the PDF to download, and "Send pre-call info": the email with the results, the call,
  // the video and the PDF attached. Customise changes the box for every lead on the offer; Remove
  // switches it off for the offer (it comes back from Offers).
  import { onMount } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import Icon from './Icon.svelte';
  import PreCallEditor from './PreCallEditor.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { evaluate, show } from '$lib/precall.js';

  let { lead } = $props();

  let data = $state(null);
  let vals = $state({});
  let saving = $state(false);
  let savedAt = $state(null);
  let open = $state(false);
  let editing = $state(false);
  let mail = $state({ from: '', to: '', cc: [], subject: '', message: '' });
  let extraCc = $state('');
  let sending = $state(false);

  const cfg = $derived(data?.config);
  async function load() {
    const r = await fetch(`/api/leads/${lead.id}/precall`);
    if (!r.ok) return;
    data = await r.json();
    vals = { ...data.values };
  }
  onMount(async () => {
    await load();
    // /leads/12?precall=1 (from a booking) opens the send box straight away
    if (page.url.searchParams.get('precall') === '1' && data?.config?.enabled) startSend();
  });

  const r = $derived(cfg ? evaluate(cfg, vals) : null);
  const dirty = $derived(!!data && JSON.stringify(vals) !== JSON.stringify(data.values));

  // save a moment after you stop typing
  let timer;
  $effect(() => {
    if (!dirty) return;
    clearTimeout(timer);
    timer = setTimeout(save, 700);
    return () => clearTimeout(timer);
  });
  async function save() {
    saving = true;
    try {
      const res = await fetch(`/api/leads/${lead.id}/precall`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ values: $state.snapshot(vals) }) });
      if (res.ok) {
        data.values = (await res.json()).values;
        savedAt = Date.now();
      }
    } finally {
      saving = false;
    }
  }

  async function saveConfig(config) {
    const res = await fetch(`/api/offers/${page.data.offer.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ precall: config }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.message || 'Could not save it');
    toast(config.enabled ? `Saved for every lead on ${page.data.offer.name}` : `Pre-call box removed from ${page.data.offer.name}. Turn it back on in Offers.`);
    editing = false;
    await load();
    invalidateAll();
    return true;
  }
  async function remove() {
    if (!(await ask(`Remove the pre-call box from every lead on ${page.data.offer.name}? What's filled in is kept, and you can turn it back on in Offers.`, { yes: 'Yes, remove' }))) return;
    try {
      await saveConfig({ ...$state.snapshot(cfg), enabled: false });
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function startSend() {
    if (dirty) await save();
    await load();
    if (!r.ready) return toast(r.calcs.length ? 'Fill in the boxes the sums need first' : 'Fill something in first', 'error');
    const regular = data.guests.map((g) => g.email);
    mail = { from: data.accounts[0]?.email || '', to: data.draft.to, cc: [], subject: data.draft.subject, message: data.draft.message, regular };
    extraCc = '';
    open = true;
  }
  const toggleCc = (e) => (mail.cc = mail.cc.includes(e) ? mail.cc.filter((x) => x !== e) : [...mail.cc, e]);
  function addCc(e) {
    e.preventDefault();
    const v = extraCc.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return toast('That email looks wrong', 'error');
    if (!mail.cc.includes(v)) mail.cc = [...mail.cc, v];
    extraCc = '';
  }
  async function send() {
    sending = true;
    try {
      const res = await fetch(`/api/leads/${lead.id}/precall/send`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ from: mail.from, to: mail.to, cc: mail.cc, subject: mail.subject, message: mail.message })
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.message || 'Could not send it');
      toast(`Pre-call info sent to ${j.to}${j.cc.length ? `, cc ${j.cc.length}` : ''}`);
      open = false;
      await invalidateAll();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      sending = false;
    }
  }
  const lastSent = $derived(
    [...lead.dials].reverse().find((d) => d.channel === 'email' && /^gmail:/.test(d.extId || '') && /pre-call|before our call/i.test(d.subject || ''))
  );
  const growMessage = (el) => {
    const fit = () => ((el.style.height = 'auto'), (el.style.height = Math.min(el.scrollHeight + 2, 420) + 'px'));
    queueMicrotask(fit);
    el.addEventListener('input', fit);
  };
  const others = $derived(r ? r.calcs.filter((x) => x !== r.big) : []);
</script>

{#if cfg?.enabled || editing}
<section class="panel pre" id="precall">
  <div class="head">
    <h2>{cfg?.title || 'Pre-call info'}</h2>
    {#if cfg && !editing}
      <span class="hacts">
        <button class="btn small ghost" onclick={() => (editing = true)} title="Change the boxes, sums and questions for this offer"><Icon name="settings" size={14} />Customise</button>
        <button class="btn small ghost rm" onclick={remove} title="Remove it from this offer"><Icon name="trash" size={14} /></button>
      </span>
    {/if}
  </div>
  {#if editing}
    <PreCallEditor config={cfg} onsave={saveConfig} oncancel={() => (editing = false)} />
  {:else if data && r}
    {#if cfg.intro}<p class="muted small">{cfg.intro}</p>{/if}
    <div class="ins">
      {#each r.items as it (it.id)}
        {#if it.kind === 'input'}
          {#if it.unit === 'percent'}
            <label class="field">{it.label}: {vals[it.id] ?? it.default ?? 0}%<input type="range" min="0" max="100" value={vals[it.id] ?? it.default ?? 0} oninput={(e) => (vals[it.id] = Number(e.currentTarget.value))} /></label>
          {:else if it.unit === 'text'}
            <label class="field">{it.label}<input bind:value={vals[it.id]} placeholder={it.placeholder || ''} /></label>
          {:else}
            <label class="field">{it.label}{it.unit === 'money' ? ' ($)' : ''}<input type="number" step="any" inputmode="decimal" bind:value={vals[it.id]} placeholder={it.placeholder || ''} /></label>
          {/if}
        {:else if it.kind === 'question'}
          <label class="field q">{it.label}<textarea rows="2" use:dictate bind:value={vals[it.id]} placeholder="Their answer"></textarea></label>
        {/if}
      {/each}
    </div>
    {#if r.calcs.length}
      <div class="out" class:empty={!r.ready}>
        {#if r.big}<div class="yr"><small>{r.big.label}</small><b>{show(r.big)}</b></div>{/if}
        {#if others.length}<div class="sm">{#each others as x}<span>{show(x)} <small>{x.label}</small></span>{/each}</div>{/if}
      </div>
    {/if}
    <p class="faint small state">{saving ? 'Saving' : savedAt ? 'Saved' : ''}{lastSent ? `${saving || savedAt ? ' · ' : ''}Last sent ${new Date(lastSent.at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}` : ''}</p>
    <div class="acts">
      <a class="btn small" class:disabled={!r.ready} href={r.ready ? `/api/leads/${lead.id}/precall.pdf` : undefined} download aria-disabled={!r.ready}><Icon name="upload" size={14} />Download PDF</a>
      <a class="btn small ghost" class:disabled={!r.ready} href={r.ready ? `/api/leads/${lead.id}/precall.pdf?inline=1` : undefined} target="_blank" rel="noopener">Preview</a>
      <button class="btn small primary" onclick={startSend} disabled={!r.ready}><Icon name="mail" size={14} />Send pre-call info</button>
    </div>
  {/if}
</section>
{/if}

{#if open}
  <div class="scrim" transition:fade={{ duration: 150 }} role="presentation" onclick={() => !sending && (open = false)}></div>
  <div class="dialog panel" role="dialog" aria-modal="true" aria-label="Send pre-call info" transition:fly={{ y: 20, duration: 200 }}>
    <h3>Send pre-call info</h3>
    {#if !data.accounts.length}
      <p class="warn">This offer has no email account yet. Pick one in <a href="/settings#offer-account">Settings > Account for this offer</a>.</p>
    {:else}
      <label class="field">From
        <select bind:value={mail.from}>{#each data.accounts as a}<option value={a.email}>{a.name ? `${a.name} <${a.email}>` : a.email}</option>{/each}</select>
      </label>
      <label class="field">To<input type="email" bind:value={mail.to} placeholder="their email" /></label>
      <div class="field">CC
        <div class="chips">
          {#each data.guests as g}
            <label class="chip" class:on={mail.cc.includes(g.email)}><input type="checkbox" checked={mail.cc.includes(g.email)} onchange={() => toggleCc(g.email)} />{g.name || g.email}</label>
          {/each}
          {#each mail.cc.filter((e) => !data.guests.some((g) => g.email === e)) as e}
            <label class="chip on"><input type="checkbox" checked onchange={() => toggleCc(e)} />{e}</label>
          {/each}
          <form class="addcc" onsubmit={addCc}><input bind:value={extraCc} placeholder="Add an email" /><button class="btn small" disabled={!extraCc.trim()}>Add</button></form>
        </div>
      </div>
      <label class="field">Subject<input bind:value={mail.subject} /></label>
      <label class="field">Message<textarea bind:value={mail.message} use:growMessage rows="8"></textarea></label>
      <p class="faint small">
        Under your message: the results{r.big?.value != null ? ` (${r.big.label}: ${show(r.big)})` : ''}{data.draft.when ? `, the call on ${data.draft.when} with its link` : ''} and the video, with the PDF attached.
        <a href="/api/leads/{lead.id}/precall.pdf?inline=1" target="_blank" rel="noopener">See the PDF</a>
      </p>
    {/if}
    <div class="dacts">
      <button class="btn small ghost" onclick={() => (open = false)} disabled={sending}>Cancel</button>
      <button class="btn small primary" onclick={send} disabled={sending || !data.accounts.length || !mail.from || !mail.to}><Icon name="mail" size={14} />{sending ? 'Sending' : 'Send'}</button>
    </div>
  </div>
{/if}

<style>
  .pre {
    padding: 20px;
    display: grid;
    gap: 12px;
  }
  .pre h2 {
    margin: 0;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .hacts {
    display: inline-flex;
    gap: 2px;
  }
  .rm {
    color: var(--red);
  }
  .q textarea {
    resize: vertical;
    font: inherit;
  }
  .sm {
    flex-wrap: wrap;
  }
  .small {
    font-size: 13px;
    margin: 0;
  }
  .ins {
    display: grid;
    gap: 10px;
  }
  .ins input[type='range'] {
    accent-color: var(--blue);
  }
  .out {
    border-radius: 12px;
    padding: 12px 14px;
    background: var(--red-soft);
    display: grid;
    gap: 4px;
  }
  .out.empty {
    background: var(--surface);
    opacity: 0.6;
  }
  .yr small,
  .sm small {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--ink-3);
  }
  .yr {
    display: grid;
  }
  .yr b {
    font-size: 28px;
    color: var(--red);
    font-variant-numeric: tabular-nums;
  }
  .sm {
    display: flex;
    gap: 16px;
    font-weight: 700;
  }
  .state {
    min-height: 16px;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .btn.disabled {
    opacity: 0.45;
    pointer-events: none;
  }
  .scrim {
    position: fixed;
    inset: 0;
    background: rgba(20, 30, 50, 0.4);
    z-index: 60;
  }
  .dialog {
    position: fixed;
    z-index: 61;
    left: 50%;
    top: 4vh;
    transform: translateX(-50%);
    width: min(620px, calc(100% - 24px));
    max-height: 92vh;
    overflow: auto;
    padding: 22px;
    display: grid;
    gap: 12px;
  }
  .dialog h3 {
    margin: 0;
  }
  .dialog textarea {
    resize: vertical;
    line-height: 1.5;
    min-height: 140px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    font-weight: 400;
  }
  .chip {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    padding: 5px 10px;
    border-radius: 999px;
    border: 1px solid var(--line);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
  .chip.on {
    border-color: var(--blue);
  }
  .addcc {
    display: flex;
    gap: 6px;
  }
  .addcc input {
    height: 32px;
    border-radius: 8px;
    border: 1px solid var(--line);
    padding: 0 8px;
    font-size: 13px;
  }
  .warn {
    margin: 0;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--yellow-soft, #fff6d6);
  }
  .dacts {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
