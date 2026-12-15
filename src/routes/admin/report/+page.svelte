<script>
  import ReportView from '$lib/components/ReportView.svelte';
  let { data } = $props();
</script>

<svelte:head><title>Platform report · Closer Desk</title></svelte:head>

<p class="back"><a href="/admin">Admin</a></p>
<header class="top">
  <h1>Platform report</h1>
  <p class="muted">Everyone on Closer Desk: calls, how long they run, leads, offers and packages, and cash collected.</p>
</header>
<ReportView r={data.r} base="/admin/report" platform />

<style>
  .back {
    margin: 0 0 6px;
    font-size: 14px;
  }
  .back a::before {
    content: '← ';
  }
  .top {
    margin-bottom: 16px;
  }
  .top h1 {
    margin: 0;
  }
  .top p {
    margin: 6px 0 0;
  }
</style>
