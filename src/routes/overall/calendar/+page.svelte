<script>
  // the same week view as an offer's Calendar, in All offers mode
  import CalendarPage from '../../calendar/+page.svelte';
  let { data } = $props();
</script>

<CalendarPage {data} />
