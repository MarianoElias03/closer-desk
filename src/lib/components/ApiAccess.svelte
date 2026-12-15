<script>
  // Settings > AI and data access: personal access keys for connecting your own AI or scripts to
  // Closer Desk (over MCP), and a download of everything in your account.
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import Icon from './Icon.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { ask } from '$lib/confirm.svelte.js';
  import { relative } from '$lib/fmt.js';

  let keys = $state(null);
  let name = $state('');
  let scope = $state('read');
  let busy = $state(false);
  let made = $state(null); // the key just made: shown once
  const endpoint = $derived(`${page.url.origin}/mcp`);

  async function load() {
    const r = await fetch('/api/keys');
    keys = r.ok ? (await r.json()).keys : [];
  }
  onMount(load);

  async function create(e) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    busy = true;
    try {
      const r = await fetch('/api/keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: name.trim(), scope }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not make the key');
      made = j.key;
      name = '';
      scope = 'read';
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }
  async function remove(k) {
    if (!(await ask(`Delete the key "${k.name}"? Anything using it stops working straight away.`))) return;
    const r = await fetch(`/api/keys?id=${k.id}`, { method: 'DELETE' });
    if (!r.ok) return toast('Could not delete it', 'error');
    if (made?.id === k.id) made = null;
    toast('Key deleted');
    load();
  }
  async function copy(text, msg = 'Copied') {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg);
    } catch {
      toast('Could not copy it. Select it and copy.', 'error');
    }
  }
  const claudeCode = (k) => `claude mcp add --transport http closer-desk ${endpoint} --header "Authorization: Bearer ${k}"`;
  const desktopJson = (k) =>
    JSON.stringify({ mcpServers: { 'closer-desk': { command: 'npx', args: ['-y', 'mcp-remote', endpoint, '--header', `Authorization: Bearer ${k}`] } } }, null, 2);
</script>

<section class="panel api">
  <h2><Icon name="bolt" size={18} /> AI and data access</h2>
  <p class="muted small">
    Connect your own AI (Claude Desktop, Claude Code, Cursor and others that support MCP) or a script to your Closer Desk. A key only ever sees your own
    account. <b>Read only</b> keys can look things up: leads, calls, outcomes, transcripts and reviews. <b>Read and write</b> keys can also add and update
    leads and log contacts, and what they change shows as "by" the key's name.
  </p>

  {#if made}
    <div class="made">
      <strong>Your new key "{made.name}"</strong>
      <p class="small">Copy it now: it won't be shown again. Keep it private, like a password.</p>
      <div class="keyrow"><code>{made.key}</code><button class="btn small" onclick={() => copy(made.key, 'Key copied')}>Copy</button></div>
      <details>
        <summary>How to connect it</summary>
        <p class="small"><b>Claude Code:</b> run this once in a terminal</p>
        <div class="keyrow"><code class="wrap">{claudeCode(made.key)}</code><button class="btn small" onclick={() => copy(claudeCode(made.key))}>Copy</button></div>
        <p class="small"><b>Claude Desktop:</b> Settings > Developer > Edit Config, and add this to the file (it needs Node.js installed)</p>
        <div class="keyrow"><pre>{desktopJson(made.key)}</pre><button class="btn small" onclick={() => copy(desktopJson(made.key))}>Copy</button></div>
        <p class="small"><b>Anything else that speaks MCP:</b> the address is <code>{endpoint}</code>, with the header <code>Authorization: Bearer</code> and your key.</p>
      </details>
      <button class="btn small ghost" onclick={() => (made = null)}>Done, I've saved it</button>
    </div>
  {/if}

  <form class="new" onsubmit={create}>
    <input bind:value={name} maxlength="60" placeholder="Name it, e.g. Claude Desktop" aria-label="Key name" />
    <select bind:value={scope} aria-label="What it can do">
      <option value="read">Read only</option>
      <option value="write">Read and write</option>
    </select>
    <button class="btn small primary" disabled={busy || !name.trim()}><Icon name="plus" size={14} />Make a key</button>
  </form>

  {#if keys?.length}
    <ul class="keys">
      {#each keys as k (k.id)}
        <li>
          <span class="kn"><strong>{k.name}</strong><span class="faint small">{k.prefix}… · {k.scope === 'write' ? 'Read and write' : 'Read only'} · made {relative(k.createdAt)}{k.lastUsedAt ? ` · last used ${relative(k.lastUsedAt)}` : ' · not used yet'}</span></span>
          <button class="btn small ghost danger" onclick={() => remove(k)}><Icon name="trash" size={14} />Delete</button>
        </li>
      {/each}
    </ul>
  {:else if keys}
    <p class="faint small">No keys yet.</p>
  {/if}

  <div class="export">
    <div>
      <strong>Download my data</strong>
      <p class="faint small">One file with your offers, leads and their history, calls with outcomes, notes, transcripts and reviews, and your daily numbers. Recordings themselves aren't included (download those from each call).</p>
    </div>
    <a class="btn small" href="/api/export" download><Icon name="down" size={14} />Download</a>
  </div>
</section>

<style>
  .api {
    display: grid;
    gap: 12px;
    padding: 20px;
  }
  .api h2 {
    display: flex;
    gap: 8px;
    align-items: center;
    margin: 0;
  }
  .small {
    margin: 0;
    font-size: 13px;
  }
  .made {
    display: grid;
    gap: 8px;
    padding: 12px;
    border-radius: 12px;
    border: 1.5px solid var(--green, #16a34a);
    background: color-mix(in srgb, var(--green, #16a34a) 7%, var(--raised, #fff));
  }
  .made .ghost {
    justify-self: start;
  }
  .keyrow {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    min-width: 0;
  }
  .keyrow code,
  .keyrow pre {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--bg, #f4f6fa);
    font-size: 12.5px;
    overflow-x: auto;
    white-space: nowrap;
  }
  .keyrow pre {
    white-space: pre;
  }
  .keyrow code.wrap {
    white-space: normal;
    word-break: break-all;
  }
  details {
    display: grid;
    gap: 8px;
  }
  details > * + * {
    margin-top: 8px;
  }
  summary {
    cursor: pointer;
    font-weight: 600;
    font-size: 13.5px;
  }
  .new {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .new input,
  .new select {
    height: 34px;
    border-radius: 8px;
    border: 1px solid var(--line);
    background: var(--raised, #fff);
    color: var(--ink);
    padding: 0 10px;
    font: inherit;
    font-size: 14px;
  }
  .new input {
    flex: 1 1 200px;
    min-width: 0;
  }
  .keys {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  .keys li {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
  }
  .kn {
    display: grid;
    min-width: 0;
  }
  .export {
    display: flex;
    gap: 12px;
    align-items: center;
    justify-content: space-between;
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }
</style>
