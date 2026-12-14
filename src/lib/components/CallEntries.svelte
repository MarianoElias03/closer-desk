<script>
  // A person's calls, one row per recording, newest first. Used in the side panel and on the call page.
  import { CALL_OUTCOMES } from '$lib/stats.js';
  import { time, dayLabel } from '$lib/fmt.js';
  import { dayKey } from '$lib/time.js';
  import Icon from './Icon.svelte';

  // entries: from callEntries(); current: { id, rec } of the page you're on; onpick: called before following the link
  let { entries, tz, current = null, onpick = () => {} } = $props();
  const list = $derived([...entries].reverse());
  const isOn = (e) => current && e.call.id === current.id && (e.rec ?? 1) === (current.rec ?? 1);
</script>

<ul class="entries">
  {#each list as e (e.href)}
    {@const o = CALL_OUTCOMES.find((x) => x.key === e.call.outcome)}
    <li>
      <a href={e.href} class:on={isOn(e)} aria-current={isOn(e) ? 'page' : undefined} onclick={onpick}>
        <span class="when">
          <b>{dayLabel(dayKey(e.call.start, tz), { weekday: 'short', day: 'numeric', month: 'short' })}</b>
          <span class="faint num">{time(e.call.start, tz)}</span>
        </span>
        <span class="what">
          <span>{e.call.kind || 'Call'}</span>
          <span class="faint small">
            {#if e.rec}<Icon name="record" size={12} /> Recording {e.rec} of {e.of}{:else if e.of}<Icon name="record" size={12} /> Recording{:else}No recording{/if}
          </span>
        </span>
        {#if o && e.call.outcome !== 'pending'}<span class="chip t-{o.tone}">{o.label}</span>{/if}
      </a>
    </li>
  {/each}
</ul>

<style>
  .entries {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  a {
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    color: inherit;
    text-decoration: none;
  }
  a:hover {
    border-color: var(--blue);
  }
  a.on {
    border-color: var(--blue);
    background: color-mix(in srgb, var(--blue) 8%, transparent);
    box-shadow: inset 3px 0 0 var(--blue);
  }
  .when {
    display: grid;
    min-width: 84px;
    font-size: 13px;
  }
  .what {
    flex: 1;
    min-width: 0;
    display: grid;
    font-size: 13.5px;
  }
  .small {
    display: inline-flex;
    gap: 4px;
    align-items: center;
    font-size: 12px;
    white-space: nowrap;
  }
  .chip {
    flex: none;
  }
</style>
