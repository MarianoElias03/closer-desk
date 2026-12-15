<script>
  import Icon from '$lib/components/Icon.svelte';
  import AuthCard from '$lib/components/AuthCard.svelte';
  import Turnstile from '$lib/components/Turnstile.svelte';
  import UsernameField from '$lib/components/UsernameField.svelte';

  let { data } = $props();
  // signin | signup | forgot | setup (the very first account on a new server)
  const joining = $derived(!!data.invite?.valid);
  let mode = $state(data.setup ? 'setup' : data.invite?.valid || data.start === 'signup' ? 'signup' : 'signin');
  let username = $state('');
  let first = $state('');
  let last = $state('');
  let handle = $state('');
  let handleOk = $state(false);
  let email = $state('');
  let password = $state('');
  let confirm = $state('');
  let terms = $state(false);
  let human = $state('');
  let busy = $state(false);
  let err = $state(data.googleError || '');
  // "Continue with Google": the server sends you to Google and back
  const googleHref = $derived(
    `/api/auth/google?${new URLSearchParams({
      next: data.next || '/dashboard',
      ...(data.team?.token ? { team: data.team.token } : {}),
      ...(data.invite?.valid ? { invite: data.invite.token } : {})
    })}`
  );
  let sent = $state(false);
  const canSignup = $derived(data.signup || joining);

  function browserName() {
    const ua = navigator.userAgent;
    const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
    return os ? `${b} on ${os}` : b;
  }
  const post = async (url, body) => {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, device: browserName() }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || 'That did not work. Try again.');
    return j;
  };
  const go = (to) => (location.href = to); // full load so every page starts signed in

  async function submit(e) {
    e.preventDefault();
    err = '';
    if ((mode === 'signup' || mode === 'setup') && password !== confirm) return (err = "The two passwords don't match");
    if (mode === 'signup' && !handleOk) return (err = 'Pick a username that is free');
    busy = true;
    try {
      if (mode === 'signin') {
        await post('/api/auth/login', { username, password });
        go(data.next.startsWith('/') && !data.next.startsWith('//') ? data.next : '/dashboard');
      } else if (mode === 'setup') {
        await post('/api/auth/setup', { username, password });
        go('/dashboard');
      } else if (mode === 'signup') {
        await post('/api/auth/signup', { first, last, username: handle, email, password, terms, invite: data.invite?.token, team: data.team?.token, turnstile: human });
        // after confirming: back to the team, or to the shared offer they came to add
        go(data.team ? `/verify?next=${encodeURIComponent('/teams')}` : data.next?.startsWith('/offers/join') ? `/verify?next=${encodeURIComponent(data.next)}` : '/verify');
      } else {
        await post('/api/auth/forgot', { email, turnstile: human });
        sent = true;
        busy = false;
      }
    } catch (e) {
      err = e.message;
      busy = false;
    }
  }
  function switchTo(m) {
    mode = m;
    err = '';
    sent = false;
  }
</script>

<svelte:head><title>{mode === 'signup' ? 'Create an account' : mode === 'forgot' ? 'Forgot password' : 'Sign in'} · Closer Desk</title></svelte:head>

<AuthCard>
  {#if mode === 'setup'}
    <h1>Create your account</h1>
    <p class="muted">This is a new Closer Desk. The first account is the admin: pick the username and password you'll sign in with.</p>
  {:else if mode === 'signup'}
    <h1>{joining ? 'Join Closer Desk' : data.team ? `Join ${data.team.name}` : 'Create your account'}</h1>
    <p class="muted">
      {data.team
        ? `Make your Closer Desk account to join ${data.team.name} on Closer Desk. Your leads and calls stay yours; the team sees your totals on its leaderboard.`
        : 'Track your dials, bookings and closes across every offer you work. Your leads and calls are yours alone.'}
    </p>
  {:else if mode === 'forgot'}
    <h1>Forgot your password?</h1>
    <p class="muted">Enter the email on your account and we'll send you a link to choose a new one.</p>
  {:else}
    <h1>Sign in</h1>
  {/if}

  {#if data.invite && !data.invite.valid}
    <p class="err" role="alert"><Icon name="x" size={14} />That invite link has expired or was already used.{data.signup ? ' You can still create an account below.' : ' Ask for a new one.'}</p>
  {/if}

  {#if mode === 'forgot' && sent}
    <p class="ok" role="status">If there's an account with {email}, a reset link is on its way. It works for 30 minutes. Check your spam folder if it hasn't arrived in a few minutes.</p>
    <div class="links"><button class="linkbtn" onclick={() => switchTo('signin')}>Back to sign in</button></div>
  {:else}
    <form onsubmit={submit}>
      {#if mode === 'signup'}
        <div class="names">
          <label class="field">First name<input bind:value={first} autocomplete="given-name" maxlength="40" required /></label>
          <label class="field">Last name<input bind:value={last} autocomplete="family-name" maxlength="40" required /></label>
        </div>
        <UsernameField bind:value={handle} bind:ok={handleOk} />
        <p class="faint small hint">Your username is public: it's how people find you. Only people in a team with you see your name.</p>
      {/if}
      {#if mode === 'signup' || mode === 'forgot'}
        <label class="field">Email<input type="email" bind:value={email} autocomplete="email" autocapitalize="none" required /></label>
      {:else}
        <label class="field">{mode === 'setup' ? 'Username' : 'Email or username'}<input bind:value={username} autocomplete="username" autocapitalize="none" required /></label>
      {/if}
      {#if mode !== 'forgot'}
        <label class="field">Password<input type="password" bind:value={password} autocomplete={mode === 'signin' ? 'current-password' : 'new-password'} required minlength={mode === 'signin' ? undefined : 8} /></label>
      {/if}
      {#if mode === 'signup' || mode === 'setup'}
        <label class="field">Password again<input type="password" bind:value={confirm} autocomplete="new-password" required /></label>
      {/if}
      {#if mode === 'signup'}
        <label class="check"><input type="checkbox" bind:checked={terms} required /><span>I agree to the <a href="/terms" target="_blank">terms</a> and <a href="/privacy" target="_blank">privacy policy</a>.</span></label>
      {/if}
      {#if mode === 'signup' || mode === 'forgot'}<Turnstile sitekey={data.turnstile} bind:token={human} />{/if}
      {#if err}<p class="err" role="alert"><Icon name="x" size={14} />{err}</p>{/if}
      <button class="btn primary wide" disabled={busy}>
        {busy ? 'One moment' : mode === 'signup' ? (joining ? 'Join' : 'Create account') : mode === 'forgot' ? 'Send reset link' : mode === 'setup' ? 'Create account' : 'Sign in'}
      </button>
    </form>
    {#if data.google && (mode === 'signin' || mode === 'signup')}
      <div class="or"><span>or</span></div>
      <a class="btn wide google" href={googleHref}>
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-2.9-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>
        Continue with Google
      </a>
      {#if mode === 'signup'}<p class="faint small">By continuing with Google you agree to the <a href="/terms" target="_blank">terms</a> and <a href="/privacy" target="_blank">privacy policy</a>.</p>{/if}
    {/if}
    {#if mode !== 'setup'}
      <div class="links">
        {#if mode === 'signin'}
          <button class="linkbtn" onclick={() => switchTo('forgot')}>Forgot password?</button>
          {#if canSignup}<button class="linkbtn" onclick={() => switchTo('signup')}>Create an account</button>{/if}
        {:else}
          <button class="linkbtn" onclick={() => switchTo('signin')}>{mode === 'signup' ? 'Have an account? Sign in' : 'Back to sign in'}</button>
        {/if}
      </div>
    {/if}
  {/if}
</AuthCard>

<style>
  .names {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .hint {
    margin: -4px 0 0;
  }
</style>
