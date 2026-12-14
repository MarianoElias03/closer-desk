<script>
  import Icon from '$lib/components/Icon.svelte';
  import AuthCard from '$lib/components/AuthCard.svelte';

  let { data } = $props();
  let code = $state('');
  let busy = $state(false);
  let err = $state('');
  let note = $state('');

  const post = async (body) => {
    const r = await fetch('/api/auth/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || 'That did not work. Try again.');
    return j;
  };
  async function submit(e) {
    e.preventDefault();
    err = '';
    busy = true;
    try {
      await post({ code });
      location.href = data.next || (data.signup ? '/settings' : '/settings#account');
    } catch (e) {
      err = e.message;
      busy = false;
    }
  }
  async function resend() {
    err = '';
    note = '';
    try {
      const j = await post({ resend: true });
      note = `A new code is on its way to ${j.sentTo}.`;
    } catch (e) {
      err = e.message;
    }
  }
  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST' });
    location.href = '/login';
  }
</script>

<svelte:head><title>Confirm your email · Closer Desk</title></svelte:head>

<AuthCard>
  <h1>Check your email</h1>
  <p class="muted">We sent a 6-digit code to <strong>{data.email}</strong>. Enter it here to {data.signup ? 'finish making your account' : 'confirm your new email'}.</p>
  <form onsubmit={submit}>
    <label class="field">Code<input bind:value={code} inputmode="numeric" autocomplete="one-time-code" maxlength="7" required /></label>
    {#if err}<p class="err" role="alert"><Icon name="x" size={14} />{err}</p>{/if}
    {#if note}<p class="ok" role="status">{note}</p>{/if}
    <button class="btn primary wide" disabled={busy}>{busy ? 'Checking' : 'Confirm'}</button>
  </form>
  <div class="links">
    <button class="linkbtn" onclick={resend}>Send a new code</button>
    {#if data.signup}<button class="linkbtn" onclick={signOut}>Wrong email? Start again</button>{:else}<a href="/settings">Back to Settings</a>{/if}
  </div>
  <p class="faint">Nothing after a few minutes? Check your spam folder.</p>
</AuthCard>
