<script>
  import { ask } from '$lib/confirm.svelte.js';
  // Settings > Account: who you're signed in as, every device signed in, change password, sign out.
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { relative } from '$lib/fmt.js';

  let { username, email = '', pendingEmail = '' } = $props();
  let newEmail = $state('');
  let editingEmail = $state(false);
  async function saveEmail(e) {
    e.preventDefault();
    const r = await fetch('/api/auth/email', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: newEmail }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.message || 'Could not send the code', 'error');
    location.href = '/verify';
  }
  let sessions = $state([]);
  let pw = $state({ current: '', next: '', again: '' });
  let changing = $state(false);

  async function load() {
    const r = await fetch('/api/auth/sessions');
    if (r.ok) sessions = (await r.json()).sessions;
  }
  onMount(load);

  async function revoke(s) {
    if (!(await ask(`Sign out ${s.device}?`, { yes: 'Yes, sign out' }))) return;
    const r = await fetch(`/api/auth/sessions?id=${s.id}`, { method: 'DELETE' });
    if (r.ok) toast(`Signed out ${s.device}`);
    load();
  }
  // deleting the account: a loud warning, and they type their username first
  async function deleteMe() {
    const me = username || '';
    const sure = await ask(
      `This permanently deletes your Closer Desk account and everything in it: every offer, lead, call, recording, transcript, note and review, your posts in teams, and your settings.\n\nIt can't be undone, and we can't get it back for you.`,
      { title: 'Delete your account?', yes: 'Delete my account', no: 'Keep it', typeToConfirm: me }
    );
    if (!sure) return;
    const r = await fetch('/api/auth/delete-account', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: me }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.message || 'Could not delete it', 'error');
    location.href = '/?deleted=1';
  }
  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST' });
    location.href = '/login';
  }
  async function change(e) {
    e.preventDefault();
    if (pw.next !== pw.again) return toast("The new passwords don't match", 'error');
    const r = await fetch('/api/auth/password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(pw) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.message || 'Could not change it', 'error');
    toast('Password changed. Your other devices are signed out.');
    pw = { current: '', next: '', again: '' };
    changing = false;
    load();
  }
</script>

<section class="panel settings-card">
  <h2>Account</h2>
  <p class="muted">Signed in as <strong>{username}</strong>{email ? ` (${email})` : ''}. The same sign-in works in the Android app.</p>
  <div class="email" id="account">
    {#if editingEmail}
      <form class="emailform" onsubmit={saveEmail}>
        <label class="field">{email ? 'New email' : 'Your email'}<input type="email" bind:value={newEmail} autocomplete="email" required /></label>
        <div class="acts"><button type="button" class="btn small ghost" onclick={() => (editingEmail = false)}>Cancel</button><button class="btn small primary">Send code</button></div>
      </form>
    {:else if email}
      <p class="small">Email <strong>{email}</strong>. You can sign in with it, and password resets go to it.{#if pendingEmail} Waiting to confirm <strong>{pendingEmail}</strong> (<a href="/verify">enter the code</a>).{/if}</p>
      <button class="btn small ghost" onclick={() => (editingEmail = true)}>Change email</button>
    {:else}
      <p class="small warnline">No email on this account yet. Add one so you can reset your password if you forget it.</p>
      <button class="btn small" onclick={() => (editingEmail = true)}>Add email</button>
    {/if}
  </div>
  <ul class="devs">
    {#each sessions as s}
      <li>
        <Icon name={/Android|app/i.test(s.device) ? 'phone' : 'today'} size={16} />
        <span><strong>{s.device}</strong>{#if s.current} <span class="faint">(this one)</span>{/if}<br /><span class="faint small">Last used {relative(s.lastSeen)}</span></span>
        {#if !s.current}<button class="btn small ghost" onclick={() => revoke(s)}>Sign out</button>{/if}
      </li>
    {/each}
  </ul>
  {#if changing}
    <form class="pw" onsubmit={change}>
      <label class="field">Current password<input type="password" bind:value={pw.current} autocomplete="current-password" required /></label>
      <label class="field">New password<input type="password" bind:value={pw.next} autocomplete="new-password" minlength="8" required /></label>
      <label class="field">New password again<input type="password" bind:value={pw.again} autocomplete="new-password" required /></label>
      <div class="acts"><button type="button" class="btn small ghost" onclick={() => (changing = false)}>Cancel</button><button class="btn small primary">Change password</button></div>
    </form>
  {/if}
  <div class="acts">
    {#if !changing}<button class="btn small" onclick={() => (changing = true)}>Change password</button>{/if}
    <button class="btn small ghost" onclick={signOut}>Sign out here</button>
  </div>
  <div class="danger" id="delete">
    <b>Delete your account</b>
    <p class="muted small">Deletes everything: every offer with its leads, calls, recordings and notes, your posts and comments in teams, your connections and settings. Teams you own pass to the next person in them. It can't be undone. Only anonymous totals are kept, as the <a href="/privacy">privacy policy</a> says.</p>
    <button class="btn small ghost danger" onclick={deleteMe}>Delete my account</button>
  </div>
</section>

<style>
  .danger {
    margin-top: 18px;
    padding-top: 14px;
    border-top: 1px solid var(--line-2);
    display: grid;
    gap: 6px;
    justify-items: start;
  }
  .danger p {
    margin: 0;
  }
  .email {
    display: flex;
    gap: 10px;
    align-items: center;
    flex-wrap: wrap;
    margin-top: 10px;
  }
  .email p {
    margin: 0;
    flex: 1 1 260px;
  }
  .emailform {
    display: grid;
    gap: 10px;
    width: 100%;
  }
  .warnline {
    color: var(--ink-2);
  }
  .devs {
    list-style: none;
    margin: 14px 0;
    padding: 0;
    display: grid;
    gap: 10px;
  }
  .devs li {
    display: flex;
    gap: 10px;
    align-items: center;
  }
  .devs li > span {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .small {
    font-size: 12.5px;
  }
  .pw {
    display: grid;
    gap: 10px;
    max-width: 360px;
    margin-bottom: 12px;
  }
  .acts {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
</style>
