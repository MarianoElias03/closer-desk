<script>
  let { title, updated, children } = $props();
</script>

<svelte:head><title>{title} · Closer Desk</title></svelte:head>

<div class="wrap">
  <article class="panel">
    <p class="back"><a href="/login">Closer Desk</a></p>
    <h1>{title}</h1>
    <p class="faint">Last updated {updated}</p>
    {@render children()}
  </article>
</div>

<style>
  .wrap {
    min-height: 100vh;
    padding: 32px 16px;
    background: var(--chalk);
  }
  article {
    box-sizing: border-box;
    max-width: 720px;
    margin: 0 auto;
    padding: 28px;
    line-height: 1.6;
  }
  h1 {
    margin: 0 0 4px;
  }
  .back {
    margin: 0 0 12px;
    font-size: 14px;
  }
  article :global(h2) {
    margin: 26px 0 6px;
    font-size: 18px;
  }
  article :global(p),
  article :global(li) {
    font-size: 15px;
  }
  article :global(ul) {
    padding-left: 20px;
  }
  @media (max-width: 560px) {
    article {
      padding: 18px;
    }
  }
</style>
