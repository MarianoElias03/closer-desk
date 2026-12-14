<script>
  // The side panel that opens instead of a call page when the person has more than one call.
  import { fade, fly } from 'svelte/transition';
  import { picker, closePicker } from '$lib/callPicker.svelte.js';
  import CallEntries from './CallEntries.svelte';
  import Icon from './Icon.svelte';

  let { tz } = $props();
  const keys = (e) => picker.open && e.key === 'Escape' && closePicker();
</script>

<svelte:window onkeydown={keys} />

{#if picker.open}
  <button class="scrim" aria-label="Close" onclick={closePicker} transition:fade={{ duration: 150 }}></button>
  <div class="sheet" role="dialog" aria-modal="true" aria-label="Calls with {picker.name}" transition:fly={{ x: 360, duration: 220 }}>
    <header>
      <div>
        <span class="faint small">{picker.entries.length} calls</span>
        <h2>{picker.name}</h2>
      </div>
      <button class="btn small ghost" onclick={closePicker} aria-label="Close"><Icon name="x" size={16} /></button>
    </header>
    <p class="faint small">Pick one to open it.</p>
    <CallEntries entries={picker.entries} {tz} onpick={closePicker} />
  </div>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 60;
    border: 0;
    padding: 0;
    background: rgb(10 15 30 / 0.35);
    cursor: default;
  }
  .sheet {
    position: fixed;
    z-index: 61;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(400px, 100vw);
    overflow-y: auto;
    display: grid;
    align-content: start;
    gap: 10px;
    padding: 18px 16px;
    background: var(--surface, #fff);
    border-left: 1px solid var(--line);
    box-shadow: -12px 0 32px rgb(10 15 30 / 0.12);
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: start;
  }
  h2 {
    margin: 2px 0 0;
  }
  .small {
    margin: 0;
    font-size: 12.5px;
  }
</style>
