<script>
  // The "are you sure?" pop-up (see $lib/confirm.svelte.js). No has the focus, so Enter never deletes by
  // accident; Esc or clicking outside is No.
  import { fade, scale } from 'svelte/transition';
  import { asking, answer } from '$lib/confirm.svelte.js';

  let noBtn = $state(null);
  let typed = $state('');
  $effect(() => {
    if (asking.open) {
      typed = '';
      queueMicrotask(() => noBtn?.focus());
    }
  });
  const ready = $derived(!asking.typeToConfirm || typed.trim().toLowerCase() === asking.typeToConfirm.trim().toLowerCase());
  const keys = (e) => asking.open && e.key === 'Escape' && (e.preventDefault(), e.stopPropagation(), answer(false));
</script>

<svelte:window onkeydowncapture={keys} />

{#if asking.open}
  <button class="scrim" aria-label="No" onclick={() => answer(false)} transition:fade={{ duration: 120 }}></button>
  <div class="box" role="alertdialog" aria-modal="true" aria-labelledby="cd-ask" transition:scale={{ start: 0.96, duration: 140 }}>
    {#if asking.title}<h2 class="title">{asking.title}</h2>{/if}
    <p id="cd-ask">{asking.message}</p>
    {#if asking.typeToConfirm}
      <label class="typeit"><span>Type <b>{asking.typeToConfirm}</b> to confirm</span><input bind:value={typed} autocomplete="off" autocapitalize="none" spellcheck="false" /></label>
    {/if}
    <div class="acts">
      <button class="btn" bind:this={noBtn} onclick={() => answer(false)}>{asking.no}</button>
      <button class="btn yes" class:danger={asking.danger} class:primary={!asking.danger} disabled={!ready} onclick={() => ready && answer(true)}>{asking.yes}</button>
    </div>
  </div>
{/if}

<style>
  .title {
    margin: 0 0 8px;
    font-size: 19px;
    color: var(--red);
  }
  .typeit {
    display: grid;
    gap: 6px;
    margin: 4px 0 14px;
    font-size: 13.5px;
    font-weight: 600;
  }
  .typeit input {
    height: 40px;
    padding: 0 12px;
    border: 1.5px solid var(--line);
    border-radius: 10px;
    background: var(--raised);
    color: var(--ink);
    font: inherit;
  }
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
