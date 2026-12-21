<script>
  // Tasks whose reminder time has come, as an alert on every page (the notification on your browsers and
  // phones goes out at the same time from the server). Done ticks it off; Later hides it until you open
  // Closer Desk again in a new tab.
  import { onMount } from 'svelte';
  import { fly } from 'svelte/transition';
  import { page } from '$app/state';
  import Icon from './Icon.svelte';
  import { taskState, refreshDue, markDone } from '$lib/tasks.svelte.js';

  const KEY = 'cd-task-later';
  let later = $state(read());
  function read() {
    try {
      return JSON.parse(sessionStorage.getItem(KEY) || '[]');
    } catch {
      return [];
    }
  }
  function snooze(t) {
    later = [...later, t.id];
    try {
      sessionStorage.setItem(KEY, JSON.stringify(later));
    } catch {}
  }
  const shown = $derived(taskState.due.filter((t) => !later.includes(t.id)));

  onMount(() => {
    refreshDue();
    const t = setInterval(refreshDue, 60e3);
    const vis = () => document.visibilityState === 'visible' && refreshDue();
    document.addEventListener('visibilitychange', vis);
    return () => (clearInterval(t), document.removeEventListener('visibilitychange', vis));
  });
</script>

{#if shown.length && !page.url.pathname.startsWith('/dashboard')}
  <div class="alerts" role="region" aria-label="Tasks due">
    {#each shown.slice(0, 2) as t (t.id)}
      <div class="alert panel" role="status" transition:fly={{ y: -12, duration: 200 }}>
        <span class="ic"><Icon name="clock" size={16} /></span>
        <span class="tx">
          <b>{t.title}</b>
          {#if t.lead}<span class="muted small">{t.lead}</span>{/if}
        </span>
        <span class="acts">
          {#if t.leadId}<a class="btn small ghost" href="/leads/{t.leadId}?offer={t.offerId}" data-sveltekit-reload>Open</a>{/if}
          <button class="btn small primary" onclick={() => markDone(t)}>Done</button>
          <button class="btn small ghost" onclick={() => snooze(t)}>Later</button>
        </span>
      </div>
    {/each}
    {#if shown.length > 2}<a class="more small" href="/dashboard#tasks">{shown.length - 2} more due on Today</a>{/if}
  </div>
{/if}

<style>
  .alerts {
    position: fixed;
    z-index: 55;
    top: 12px;
    right: 16px;
    width: min(440px, calc(100vw - 32px));
    display: grid;
    gap: 8px;
  }
  .alert {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
    padding: 10px 12px;
    border-left: 4px solid var(--yellow);
    box-shadow: 0 10px 30px -12px rgba(20, 30, 50, 0.35);
  }
  .ic {
    color: var(--yellow-ink);
    display: grid;
  }
  .tx {
    flex: 1 1 160px;
    display: grid;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .acts {
    display: flex;
    gap: 6px;
    margin-left: auto;
  }
  .more {
    justify-self: end;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--raised);
    color: var(--ink-2);
  }
</style>
