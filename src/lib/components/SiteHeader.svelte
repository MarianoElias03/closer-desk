<script>
  // The header on the public pages (homepage, docs): the logo, Features, Docs, and Sign in / Sign up,
  // or Dashboard when you're already signed in.
  import { page } from '$app/state';
  const signedIn = $derived(!!page.data.user);
  const on = (p) => page.url.pathname.startsWith(p);
</script>

<header class="site">
  <div class="in">
    <a class="brand" href="/" aria-label="Closer Desk">
      <span class="mark" aria-hidden="true"><i class="t-red"></i><i class="t-blue"></i><i class="t-yellow"></i><i class="t-green"></i></span>
      <span class="name">Closer Desk</span>
    </a>
    <nav aria-label="Site">
      <a href="/#features" class="hide-s">Features</a>
      <a href="/docs" class="hide-s" class:on={on('/docs')}>Docs</a>
      <a href="/changelog" class:on={on('/changelog')}>Changelog</a>
      {#if signedIn}
        <a class="btn primary small" href="/dashboard">Dashboard</a>
      {:else}
        <a href="/login" class="hide-s">Sign in</a>
        <a class="btn primary small" href="/login?start=signup">Sign up</a>
      {/if}
    </nav>
  </div>
</header>

<style>
  .site {
    position: sticky;
    top: 0;
    z-index: 20;
    background: color-mix(in srgb, var(--chalk) 85%, transparent);
    backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--line-2, var(--line));
  }
  .in {
    max-width: 1120px;
    margin: 0 auto;
    padding: 12px 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .brand {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    color: var(--ink);
    text-decoration: none;
  }
  .mark {
    display: inline-flex;
    gap: 3px;
    align-items: flex-end;
    height: 24px;
  }
  .mark i {
    width: 5px;
    border-radius: 3px;
    background: var(--tone);
  }
  .mark i:nth-child(1) {
    height: 18px;
  }
  .mark i:nth-child(2) {
    height: 24px;
  }
  .mark i:nth-child(3) {
    height: 14px;
  }
  .mark i:nth-child(4) {
    height: 20px;
  }
  .name {
    font-weight: 800;
    font-size: 18px;
    letter-spacing: -0.01em;
    white-space: nowrap;
  }
  nav {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  nav a:not(.btn) {
    padding: 8px 10px;
    border-radius: 8px;
    color: var(--ink-2);
    font-weight: 600;
    font-size: 14.5px;
    text-decoration: none;
  }
  nav a:not(.btn):hover,
  nav a.on {
    color: var(--ink);
    background: var(--iron-soft);
  }
  nav .btn {
    margin-left: 4px;
    text-decoration: none;
  }
  @media (max-width: 560px) {
    .hide-s {
      display: none;
    }
  }
</style>
