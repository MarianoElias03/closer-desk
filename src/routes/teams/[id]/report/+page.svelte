<script>
  import ReportView from '$lib/components/ReportView.svelte';
  let { data } = $props();
</script>

<svelte:head><title>{data.team.name} report · Closer Desk</title></svelte:head>

<p class="back"><a href="/teams/{data.team.id}">{data.team.name}</a></p>
<header class="top">
  <h1>Team report</h1>
  <p class="muted">Everyone in {data.team.name}: calls, how long they run, leads, offers and packages, and cash collected. Only the owner and admins see this.</p>
</header>
<ReportView r={data.r} base="/teams/{data.team.id}/report" />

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
