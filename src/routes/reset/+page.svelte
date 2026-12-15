<script>
  import Icon from '$lib/components/Icon.svelte';
  import AuthCard from '$lib/components/AuthCard.svelte';

  let { data } = $props();
  let password = $state('');
  let confirm = $state('');
  let busy = $state(false);
  let err = $state('');

  async function submit(e) {
    e.preventDefault();
    err = '';
    if (password !== confirm) return (err = "The two passwords don't match");
    busy = true;
    try {
      const r = await fetch('/api/auth/reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: data.token, password }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'That did not work. Try again.');
      location.href = '/dashboard';
    } catch (e) {
      err = e.message;
      busy = false;
    }
  }
</script>

<svelte:head><title>Choose a new password · Closer Desk</title></svelte:head>

<AuthCard>
  {#if data.valid}
    <h1>Choose a new password</h1>
    <p class="muted">You'll be signed in here, and signed out on every other device.</p>
    <form onsubmit={submit}>
      <label class="field">New password<input type="password" bind:value={password} autocomplete="new-password" minlength="8" required /></label>
      <label class="field">New password again<input type="password" bind:value={confirm} autocomplete="new-password" required /></label>
      {#if err}<p class="err" role="alert"><Icon name="x" size={14} />{err}</p>{/if}
      <button class="btn primary wide" disabled={busy}>{busy ? 'One moment' : 'Save and sign in'}</button>
    </form>
  {:else}
    <h1>That link has expired</h1>
    <p class="muted">Reset links work once, for 30 minutes. Ask for a new one from the sign-in page.</p>
    <a class="btn primary wide" href="/login">Back to sign in</a>
  {/if}
</AuthCard>
