<script>
  // The phone system's dialer, docked bottom-right (above the tab bar on a phone). It stays loaded once
  // opened, so a call keeps going while you move around Closer Desk; closing it just hides it.
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import Icon from './Icon.svelte';
  import { dialer, usePhone, callNumber, openDialer } from '$lib/phone.svelte.js';

  let box = $state();
  $effect(() => usePhone(page.data.phone));

  onMount(() => {
    // every tel: link calls through the phone system (ctrl/cmd-click still uses the device's own app)
    const onclick = (e) => {
      const a = e.target.closest?.('a[href^="tel:"]');
      if (!a || !dialer.provider || e.metaKey || e.ctrlKey || e.shiftKey || a.dataset.native != null) return;
      if (callNumber(decodeURIComponent(a.getAttribute('href').slice(4)), box)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener('click', onclick, true);
    return () => document.removeEventListener('click', onclick, true);
  });
</script>

{#if dialer.provider && dialer.provider !== 'zoom'}
  <div class="dialer" class:open={dialer.open} role="dialog" aria-label="{dialer.name} dialer" aria-hidden={!dialer.open}>
    <header>
      <strong><Icon name="phone" size={15} />{dialer.name}</strong>
      {#if dialer.number}<span class="faint num">{dialer.number}</span>{/if}
      <span class="grow"></span>
      {#if dialer.number}<a class="btn small ghost" href="tel:{dialer.number}" data-native title="Call from this device instead">This device</a>{/if}
      <button class="btn small ghost" onclick={() => (dialer.open = false)} aria-label="Hide the dialer"><Icon name="down" size={16} /></button>
    </header>
    {#if dialer.error}<p class="err">{dialer.error}</p>{/if}
    {#if dialer.loggedIn === false}<p class="hint">Sign in to {dialer.name} below. The call starts once you're in.</p>{/if}
    <div class="frame" id="cd-dialer-frame" bind:this={box}></div>
  </div>
  {#if !dialer.open && dialer.started}
    <button class="fab" onclick={() => openDialer(box)} title="Open the {dialer.name} dialer" aria-label="Open the {dialer.name} dialer"><Icon name="phone" size={20} /></button>
  {/if}
{/if}

<style>
  .dialer {
    position: fixed;
    z-index: 55;
    right: 16px;
    bottom: 16px;
    width: 380px;
    max-width: calc(100vw - 16px);
    max-height: calc(100dvh - 32px);
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
    border-radius: 16px;
    background: var(--surface);
    border: 1px solid var(--line);
    box-shadow: 0 18px 48px rgb(10 15 30 / 0.25);
    /* hidden, not removed, so a call in progress carries on */
    visibility: hidden;
    transform: translateY(12px);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.15s, transform 0.15s, visibility 0.15s;
  }
  .dialer.open {
    visibility: visible;
    transform: none;
    opacity: 1;
    pointer-events: auto;
  }
  header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 2px 4px;
    min-width: 0;
  }
  header strong {
    display: inline-flex;
    gap: 6px;
    align-items: center;
  }
  .num {
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .grow {
    flex: 1;
  }
  .frame {
    min-height: 0;
    overflow: auto;
    display: flex;
    justify-content: center;
  }
  .frame :global(iframe) {
    max-width: 100%;
    border: 0;
  }
  .frame :global(.dp-frame) {
    width: 100%;
    height: 520px;
  }
  .err,
  .hint {
    margin: 0 4px;
    font-size: 13px;
  }
  .err {
    color: var(--red);
  }
  .hint {
    color: var(--ink-2);
  }
  .fab {
    position: fixed;
    z-index: 55;
    right: 18px;
    bottom: 18px;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    border: 0;
    display: grid;
    place-items: center;
    background: var(--blue);
    color: #fff;
    box-shadow: 0 8px 24px rgb(10 15 30 / 0.25);
  }
  @media (max-width: 860px) {
    .dialer {
      right: 8px;
      left: 8px;
      width: auto;
      bottom: 76px;
      max-height: calc(100dvh - 92px);
    }
    .fab {
      bottom: 80px;
      right: 14px;
    }
  }
</style>
