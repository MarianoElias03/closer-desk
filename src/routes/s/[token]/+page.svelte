<script>
  import CallViewer from '$lib/components/CallViewer.svelte';
  let { data } = $props();
</script>

<svelte:head>
  <title>Call with {data.call.prospect} · Closer Desk</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main class="wrap">
  <p class="brand">Closer Desk <span class="faint">· shared call</span></p>
  <CallViewer call={data.call} notes={data.notes} />
  <p class="faint small foot">Shared with you by {data.call.closer || 'a closer'}. Only people with this link can open it.</p>
</main>

<style>
  .wrap {
    max-width: 860px;
    margin: 0 auto;
    padding: 28px 16px 48px;
  }
  .brand {
    margin: 0 0 18px;
    font-weight: 800;
    font-size: 14px;
  }
  .small {
    font-size: 12.5px;
  }
  .foot {
    text-align: center;
  }
</style>
