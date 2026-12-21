<script>
  // Settings > Email templates: emails you start from on a lead (Email > Start from), with files attached.
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import Icon from './Icon.svelte';
  import InsertField from './InsertField.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { ask } from '$lib/confirm.svelte.js';

  // embedded: opened from the email box on a lead ("New template…"), straight into a new template;
  // onclose(template or null) when you're done with it
  let { embedded = false, onclose = null } = $props();

  let list = $state(null);
  let editing = $state(embedded ? { id: null, name: '', subject: '', body: '', offerId: page.data.offer?.id ?? '', files: [] } : null); // { id?, name, subject, body, offerId, files }
  let busy = $state(false);
  let uploading = $state(false);
  let bodyEl = $state();
  let fileEl = $state();
  const offers = $derived(page.data.offers || []);
  const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

  onMount(load);
  async function load() {
    const r = await fetch('/api/templates');
    list = r.ok ? (await r.json()).templates : [];
  }
  const blank = () => ({ id: null, name: '', subject: '', body: '', offerId: '', files: [] });
  const edit = (t) => (editing = t ? { ...t, offerId: t.offerId ?? '' } : blank());

  function insert(ph) {
    const el = bodyEl;
    if (!el) return (editing.body += ph);
    const [s, e] = [el.selectionStart ?? editing.body.length, el.selectionEnd ?? editing.body.length];
    editing.body = editing.body.slice(0, s) + ph + editing.body.slice(e);
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = el.selectionEnd = s + ph.length;
    });
  }

  async function save(e) {
    e?.preventDefault();
    busy = true;
    try {
      const r = await fetch('/api/templates', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(editing) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not save it');
      editing = { ...j.template, offerId: j.template.offerId ?? '' };
      await load();
      toast('Template saved');
      // made from the email box: saving puts it straight into that email
      if (embedded && e) onclose?.(editing);
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    } finally {
      busy = false;
    }
  }

  async function addFiles(e) {
    const picked = [...e.currentTarget.files];
    e.currentTarget.value = '';
    if (!picked.length) return;
    // a new template is saved first, so the files have somewhere to go
    if (!editing.id && !(await save())) return;
    uploading = true;
    try {
      for (const f of picked) {
        const r = await fetch(`/api/templates/files?id=${editing.id}`, { method: 'POST', headers: { 'content-type': f.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(f.name) }, body: f });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.message || `Could not attach ${f.name}`);
        editing.files = j.template.files;
      }
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      uploading = false;
    }
  }
  async function dropFile(f) {
    const r = await fetch(`/api/templates/files?id=${editing.id}&file=${f.id}`, { method: 'DELETE' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.message || 'Could not remove it', 'error');
    editing.files = j.template.files;
    await load();
  }
  async function remove(t) {
    if (!(await ask(`Delete the "${t.name}" template${t.files.length ? ' and its attached files' : ''}? Emails already sent aren't affected.`, { title: 'Delete template?', yes: 'Delete' }))) return;
    const r = await fetch(`/api/templates?id=${t.id}`, { method: 'DELETE' });
    if (!r.ok) return toast('Could not delete it', 'error');
    if (editing?.id === t.id) editing = null;
    await load();
    toast('Template deleted');
  }
</script>

<section class="panel settings-card" class:embedded id={embedded ? undefined : 'templates'}>
  <div class="head">
    <h2>{embedded ? 'New email template' : 'Email templates'}</h2>
    {#if !editing}<button class="btn small" onclick={() => edit(null)}><Icon name="plus" size={14} />New template</button>{/if}
  </div>
  <p class="faint small">
    {#if embedded}Write it once and pick it from <b>Template</b> whenever you email a lead. Use Insert lead detail for things like their first name, so it fits everyone.{:else}Emails you send often, like a post-call brief with the assessment documents attached. Pick one from <b>Template</b> when you email a lead (or make a new one there); their details fill in, and you can change anything before sending.{/if}
  </p>

  {#if editing}
    <form class="edit" onsubmit={save}>
      <div class="two">
        <label class="field">Name<input bind:value={editing.name} placeholder="Post-call brief" required /></label>
        <label class="field">Use on
          <select bind:value={editing.offerId}>
            <option value="">Every offer</option>
            {#each offers as o (o.id)}<option value={o.id}>{o.name}</option>{/each}
          </select>
        </label>
      </div>
      <label class="field">Subject<input bind:value={editing.subject} placeholder={'Your assessment, {firstName|there}'} /></label>
      <div class="field">
        <span class="lbl">Message <InsertField kind="email" oninsert={insert} /></span>
        <textarea bind:this={bodyEl} bind:value={editing.body} rows="9" placeholder={'Hi {firstName|there},\n\nThanks for your time today. Attached are the assessment documents…'}></textarea>
      </div>
      <div class="field">Attached files
        <div class="files">
          {#each editing.files as f (f.id)}
            <span class="chip"><Icon name="file" size={13} /><span class="fn">{f.name}</span><span class="faint">{kb(f.size)}</span>
              <button type="button" class="x" onclick={() => dropFile(f)} aria-label="Remove {f.name}"><Icon name="x" size={12} /></button>
            </span>
          {/each}
          <button type="button" class="btn small ghost" onclick={() => fileEl.click()} disabled={uploading}><Icon name="upload" size={14} />{uploading ? 'Attaching…' : 'Attach files'}</button>
          <input bind:this={fileEl} type="file" multiple hidden onchange={addFiles} />
        </div>
        <small class="faint">Up to 20 MB together. Your signature is added when you send, if it's switched on.</small>
      </div>
      <div class="acts">
        {#if editing.id && !embedded}<button type="button" class="btn small ghost danger" onclick={() => remove(editing)}>Delete</button>{/if}
        <span class="sp"></span>
        <button type="button" class="btn small ghost" onclick={() => (embedded ? onclose?.(editing.id ? editing : null) : (editing = null))}>{embedded ? (editing.id ? 'Use it' : 'Cancel') : 'Done'}</button>
        <button class="btn small primary" disabled={busy}>{busy ? 'Saving…' : 'Save template'}</button>
      </div>
    </form>
  {:else if list === null}
    <p class="faint">Loading</p>
  {:else if !list.length}
    <p class="faint">No templates yet.</p>
  {:else}
    <ul class="list">
      {#each list as t (t.id)}
        <li>
          <button class="row" onclick={() => edit(t)}>
            <span class="nm">{t.name}</span>
            <span class="faint small">{t.subject || 'No subject'}{t.files.length ? ` · ${t.files.length} attached` : ''}{t.offerId ? ` · ${offers.find((o) => o.id === t.offerId)?.name || 'one offer'}` : ''}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .embedded {
    padding: 22px;
    margin: 0;
  }
  @media (max-width: 560px) {
    .embedded {
      padding: 16px;
    }
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
  }
  .head h2 {
    margin: 0;
  }
  .edit {
    display: grid;
    gap: 12px;
    margin-top: 12px;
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
  .lbl {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  textarea {
    resize: vertical;
    line-height: 1.5;
  }
  .files {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    font-weight: 400;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 6px 4px 10px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--raised);
    font-size: 13px;
    max-width: 100%;
    min-width: 0;
  }
  .fn {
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
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .sp {
    flex: 1;
  }
  .danger {
    color: var(--red);
  }
  .list {
    list-style: none;
    margin: 12px 0 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  .row {
    width: 100%;
    display: grid;
    gap: 2px;
    text-align: left;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--line-2);
    background: var(--raised);
    color: inherit;
    font: inherit;
  }
  .row:hover {
    border-color: var(--line);
  }
  .nm {
    font-weight: 600;
  }
</style>
