<script>
  import { ask } from '$lib/confirm.svelte.js';
  // Write an email to a lead without leaving Closer Desk. Sends from a connected account with your
  // signature for it underneath, and the email goes on the lead's history.
  import { fade, fly } from 'svelte/transition';
  import { invalidateAll } from '$app/navigation';
  import Icon from './Icon.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import EmailTemplates from './EmailTemplates.svelte';

  // automation: an id to start from straight away (e.g. 'Send an automation')
  let { lead, onclose, automation = null } = $props();

  let info = $state(null);
  let m = $state({ from: '', to: lead.email || '', cc: [], subject: '', message: '', signature: true, automationId: null, templateId: null, fileIds: [] });

  let extraCc = $state('');
  let sending = $state(false);

  // a template made from here ("New template…") goes straight into this email
  let making = $state(false);
  async function made(t) {
    making = false;
    if (!t) return (picked = picked);
    const j = await fetch(`/api/leads/${lead.id}/email`).then((r) => r.json()).catch(() => null);
    if (j) info = { ...info, templates: j.templates };
    await useStart(`t:${t.id}`);
  }
  function pick(v) {
    if (v === 'new') {
      making = true;
      return;
    }
    useStart(v);
  }

  $effect(() => {
    fetch(`/api/leads/${lead.id}/email`)
      .then((r) => r.json())
      .then((j) => {
        info = j;
        m.from = j.accounts[0]?.email || '';
        m.to = j.to || m.to;
        if (automation != null) useStart(`a:${automation}`);
        queueMicrotask(() => document.querySelector('.compose input[name="subject"]')?.focus());
      })
      .catch(() => (info = { accounts: [], guests: [] }));
  });

  // start from one of your templates ('t:<id>') or automations ('a:<id>'), filled in for this lead
  // (you can still change anything; a template's files come attached, and you can take any off)
  let picked = $state('');
  const pickedA = $derived(picked.startsWith('a:') ? info?.automations?.find((a) => `a:${a.id}` === picked) : null);
  const pickedT = $derived(picked.startsWith('t:') ? info?.templates?.find((t) => `t:${t.id}` === picked) : null);
  const files = $derived((pickedT?.files || []).filter((f) => m.fileIds.includes(f.id)));
  const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  async function useStart(v) {
    if (v && dirty && picked !== v && !(await ask(`Replace what you wrote with this ${v.startsWith('t:') ? 'template' : 'automation'}?`, { yes: 'Yes, replace', danger: false }))) return (picked = picked);
    picked = v;
    m.automationId = null;
    m.templateId = null;
    m.fileIds = [];
    const a = v.startsWith('a:') ? info?.automations?.find((x) => `a:${x.id}` === v) : null;
    const t = v.startsWith('t:') ? info?.templates?.find((x) => `t:${x.id}` === v) : null;
    if (!a && !t) return;
    m.subject = (a || t).subject;
    m.message = (a || t).message;
    if (t) {
      m.templateId = t.id;
      m.fileIds = t.files.map((f) => f.id);
    } else m.automationId = a.id;
    if (a?.fromEmail && info.accounts.some((x) => x.email === a.fromEmail)) m.from = a.fromEmail;
    queueMicrotask(() => document.querySelectorAll('.compose textarea').forEach((t) => t.dispatchEvent(new Event('input'))));
  }
  const acct = $derived(info?.accounts.find((a) => a.email === m.from));
  const dirty = $derived(!!(m.subject.trim() || m.message.trim()));
  const toggleCc = (e) => (m.cc = m.cc.includes(e) ? m.cc.filter((x) => x !== e) : [...m.cc, e]);
  function addCc(e) {
    e.preventDefault();
    const v = extraCc.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return toast('That email looks wrong', 'error');
    if (!m.cc.includes(v)) m.cc = [...m.cc, v];
    extraCc = '';
  }
  async function close() {
    if (sending) return;
    if (dirty && !(await ask('Close without sending? What you wrote will be lost.', { yes: 'Yes, close it' }))) return;
    onclose();
  }
  async function send() {
    sending = true;
    try {
      const r = await fetch(`/api/leads/${lead.id}/email`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.message || 'Could not send it');
      toast(`Email sent to ${j.to}${j.cc.length ? `, cc ${j.cc.length}` : ''}`);
      onclose();
      await invalidateAll();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      sending = false;
    }
  }
  function onkey(e) {
    // the New template window is on top: Esc closes just that
    if (making) {
      if (e.key === 'Escape') (e.preventDefault(), made(null));
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !sending) {
      e.preventDefault();
      send();
    }
  }
  const grow = (el) => {
    const fit = () => ((el.style.height = 'auto'), (el.style.height = Math.min(el.scrollHeight + 2, window.innerHeight * 0.45) + 'px'));
    queueMicrotask(fit);
    el.addEventListener('input', fit);
  };
</script>

<svelte:window onkeydown={onkey} />

<div class="scrim" transition:fade={{ duration: 150 }} role="presentation" onclick={close}></div>
<div class="dialog panel compose" role="dialog" aria-modal="true" aria-label="Email {lead.business || lead.contact || 'this lead'}" transition:fly={{ y: 20, duration: 200 }}>
  <h3><Icon name="mail" size={18} />Email {lead.contact || lead.business || 'this lead'}</h3>
  {#if !info}
    <p class="faint">Loading</p>
  {:else if !info.accounts.length}
    <p class="warn">This offer has no email account yet. Pick one in <a href="/settings#offer-account">Settings > Account for this offer</a>.</p>
  {:else}
    <div class="field tplf">
      <span class="tplh"><label for="tpl-pick">Template</label><a class="small" href="/settings#templates">Manage templates</a></span>
        <select id="tpl-pick" value={picked} onchange={(e) => pick(e.currentTarget.value)}>
          <option value="">A blank email</option>
          {#if info.templates?.length}
            <optgroup label="Templates">
              {#each info.templates as t}<option value="t:{t.id}">{t.name}{t.files.length ? ` (${t.files.length} attached)` : ''}</option>{/each}
            </optgroup>
          {/if}
          {#if info.automations?.length}
            <optgroup label="Automations">
              {#each info.automations as a}<option value="a:{a.id}">{a.name}{a.enabled ? '' : ' (switched off)'}</option>{/each}
            </optgroup>
          {/if}
          <option value="new">+ New template…</option>
        </select>
    </div>
    {#if pickedA?.problem}<p class="warn small">On its own this automation wouldn't send to them: {pickedA.problem}. Check the message before sending.</p>{/if}
    <div class="two">
      <label class="field">From
        <select bind:value={m.from}>{#each info.accounts as a}<option value={a.email}>{a.name ? `${a.name} <${a.email}>` : a.email}</option>{/each}</select>
      </label>
      <label class="field">To<input type="email" bind:value={m.to} placeholder="their email" /></label>
    </div>
    {#if info.guests.length || m.cc.length}
      <div class="field">CC
        <div class="chips">
          {#each info.guests as g}
            <label class="chip" class:on={m.cc.includes(g.email)}><input type="checkbox" checked={m.cc.includes(g.email)} onchange={() => toggleCc(g.email)} />{g.name || g.email}</label>
          {/each}
          {#each m.cc.filter((e) => !info.guests.some((g) => g.email === e)) as e}
            <label class="chip on"><input type="checkbox" checked onchange={() => toggleCc(e)} />{e}</label>
          {/each}
          <form class="addcc" onsubmit={addCc}><input bind:value={extraCc} placeholder="Add an email" /><button class="btn small" disabled={!extraCc.trim()}>Add</button></form>
        </div>
      </div>
    {:else}
      <form class="addcc solo" onsubmit={addCc}><span class="k">CC</span><input bind:value={extraCc} placeholder="Add someone (optional)" /><button class="btn small" disabled={!extraCc.trim()}>Add</button></form>
    {/if}
    <label class="field">Subject<input name="subject" bind:value={m.subject} placeholder="What it's about" /></label>
    <label class="field">Message<textarea bind:value={m.message} use:grow rows="7" placeholder="Hi {(lead.contact || '').split(' ')[0] || 'there'}, …"></textarea></label>
    {#if files.length}
      <div class="field">Attached
        <div class="chips">
          {#each files as f (f.id)}
            <span class="chip on file"><Icon name="file" size={13} />{f.name} <span class="faint">{kb(f.size)}</span>
              <button type="button" class="x" onclick={() => (m.fileIds = m.fileIds.filter((id) => id !== f.id))} aria-label="Don't attach {f.name}"><Icon name="x" size={12} /></button>
            </span>
          {/each}
        </div>
      </div>
    {/if}
    {#if acct?.signature}
      <label class="sigon"><input type="checkbox" bind:checked={m.signature} />Add my signature</label>
      {#if m.signature}<div class="sig">{@html acct.signature}</div>{/if}
    {:else}
      <p class="faint small">No signature for {m.from} yet. Add one in <a href="/settings#email">Settings > Email accounts</a>.</p>
    {/if}
    <p class="faint small">Links can be written as [words](https://…). It goes on {lead.business || 'the lead'}'s history once sent.</p>
  {/if}
  <div class="dacts">
    <span class="faint small keys">Ctrl+Enter sends, Esc closes</span>
    <button class="btn small ghost" onclick={close} disabled={sending}>Cancel</button>
    <button class="btn small primary" onclick={send} disabled={sending || !info?.accounts.length || !m.from || !m.to.trim() || !m.subject.trim() || !m.message.trim()}><Icon name="mail" size={14} />{sending ? 'Sending' : 'Send'}</button>
  </div>
</div>

{#if making}
  <div class="scrim top" role="presentation"></div>
  <div class="tpldlg" role="dialog" aria-modal="true" aria-label="New email template">
    <EmailTemplates embedded onclose={made} />
  </div>
{/if}

<style>
  .tplf {
    display: grid;
    gap: 6px;
  }
  .tplh {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 10px;
  }
  .tplh a {
    font-weight: 500;
  }
  .scrim.top {
    z-index: 62;
  }
  .tpldlg {
    position: fixed;
    z-index: 63;
    left: 50%;
    top: 3vh;
    transform: translateX(-50%);
    width: min(720px, calc(100% - 24px));
    max-height: 94vh;
    overflow: auto;
    border-radius: 16px;
    box-shadow: 0 24px 60px -20px rgba(20, 30, 50, 0.5);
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
    width: min(680px, calc(100% - 24px));
    max-height: 92vh;
    overflow: auto;
    padding: 22px;
    display: grid;
    gap: 12px;
  }
  h3 {
    margin: 0;
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  @media (max-width: 560px) {
    .two {
      grid-template-columns: 1fr;
    }
  }
  textarea {
    resize: vertical;
    line-height: 1.5;
    min-height: 150px;
  }
  .file {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .x {
    border: 0;
    background: none;
    padding: 2px;
    display: inline-grid;
    color: inherit;
    cursor: pointer;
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
    align-items: center;
  }
  .addcc input {
    height: 32px;
    border-radius: 8px;
    border: 1px solid var(--line);
    padding: 0 8px;
    font-size: 13px;
  }
  .addcc.solo input {
    flex: 1;
  }
  .k {
    font-size: 13px;
    font-weight: 600;
  }
  .sigon {
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 14px;
  }
  .sig {
    padding: 12px 14px;
    border: 1px dashed var(--line);
    border-radius: 10px;
    background: #fff;
    color: #1a2433;
    font-family: Helvetica, Arial, sans-serif;
    font-size: 13px;
    max-height: 220px;
    overflow: auto;
  }
  .sig :global(img) {
    max-width: 100%;
    height: auto;
  }
  .sig :global(p) {
    margin: 0;
  }
  .small {
    font-size: 13px;
    margin: 0;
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
    align-items: center;
    gap: 8px;
  }
  .keys {
    margin-right: auto;
  }
</style>
