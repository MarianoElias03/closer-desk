<script>
  // The "are you sure?" pop-up (see $lib/confirm.svelte.js). No has the focus, so Enter never deletes by
  // accident; Esc or clicking outside is No.
  import { fade, scale } from 'svelte/transition';
  import { asking, answer } from '$lib/confirm.svelte.js';

  let noBtn = $state(null);
  $effect(() => {
    if (asking.open) queueMicrotask(() => noBtn?.focus());
  });
  const keys = (e) => asking.open && e.key === 'Escape' && (e.preventDefault(), e.stopPropagation(), answer(false));
</script>

<svelte:window onkeydowncapture={keys} />

{#if asking.open}
  <button class="scrim" aria-label="No" onclick={() => answer(false)} transition:fade={{ duration: 120 }}></button>
  <div class="box" role="alertdialog" aria-modal="true" aria-labelledby="cd-ask" transition:scale={{ start: 0.96, duration: 140 }}>
    <p id="cd-ask">{asking.message}</p>
    <div class="acts">
      <button class="btn" bind:this={noBtn} onclick={() => answer(false)}>{asking.no}</button>
      <button class="btn yes" class:danger={asking.danger} class:primary={!asking.danger} onclick={() => answer(true)}>{asking.yes}</button>
    </div>
  </div>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 90;
    border: 0;
    padding: 0;
    background: rgb(10 15 30 / 0.4);
    cursor: default;
  }
  .box {
    position: fixed;
    z-index: 91;
    left: 50%;
    top: 30vh;
    translate: -50% 0;
    width: min(420px, calc(100vw - 32px));
    display: grid;
    gap: 16px;
    padding: 20px;
    border-radius: 14px;
    background: var(--raised, #fff);
    color: var(--ink);
    border: 1px solid var(--line);
    box-shadow: 0 18px 48px rgb(10 15 30 / 0.22);
  }
  p {
    margin: 0;
    font-size: 15px;
    line-height: 1.45;
    white-space: pre-wrap;
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  .yes.danger {
    background: var(--red);
    border-color: var(--red);
    color: #fff;
  }
  .yes.danger:hover {
    filter: brightness(0.92);
  }
</style>
