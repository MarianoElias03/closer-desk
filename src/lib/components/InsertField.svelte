<script>
  // "Insert" dropdown for message boxes: pick a lead detail ({firstName}, {fullName}, {username}...) and,
  // optionally, what to use when the lead doesn't have it ({firstName|mate}).
  import Icon from './Icon.svelte';
  import { fieldsFor, tokenFor } from '$lib/merge.js';

  let { kind = 'email', oninsert } = $props();
  let open = $state(false);
  let fallback = $state('');
  let hover = $state(null);
  let root = $state();

  const fields = $derived(fieldsFor(kind));
  const groups = $derived([...new Set(fields.map((f) => f.group))].map((g) => ({ g, items: fields.filter((f) => f.group === g) })));

  function pick(f) {
    oninsert?.(tokenFor(f.key, fallback));
    open = false;
    fallback = '';
  }
  function onwindow(e) {
    if (open && root && !root.contains(e.target)) open = false;
  }
  function onkey(e) {
    if (e.key === 'Escape' && open) {
      open = false;
      e.stopPropagation();
    }
  }
</script>

<svelte:window onclick={onwindow} onkeydown={onkey} />

<div class="ins" bind:this={root}>
  <button type="button" class="btn small" onclick={() => (open = !open)} aria-expanded={open} aria-haspopup="menu">
    <Icon name="plus" size={14} />Insert lead detail<Icon name="down" size={14} />
  </button>
  {#if open}
    <div class="menu" role="menu">
      <label class="fb">
        <span>If the lead doesn't have it, use</span>
        <input bind:value={fallback} maxlength="40" placeholder={hover ? (hover.fallback ? `${hover.fallback} (default)` : 'nothing (default)') : 'e.g. mate'} />
      </label>
      {#each groups as { g, items } (g)}
        <div class="grp">{g}</div>
        {#each items as f (f.key)}
          <button type="button" role="menuitem" class="item" onclick={() => pick(f)} onmouseenter={() => (hover = f)} onfocus={() => (hover = f)}>
            <span>{f.label}</span>
            <code>{tokenFor(f.key, fallback)}</code>
          </button>
        {/each}
      {/each}
    </div>
  {/if}
</div>

<style>
  .ins {
    position: relative;
    display: inline-block;
  }
  .ins > .btn {
    display: inline-flex;
    gap: 6px;
    align-items: center;
  }
  .menu {
    position: absolute;
    z-index: 40;
    top: calc(100% + 6px);
    left: 0;
    width: min(320px, calc(100vw - 32px));
    max-height: 360px;
    overflow-y: auto;
    padding: 8px;
    border-radius: var(--r-ctl);
    background: var(--surface);
    border: 1px solid var(--line);
    box-shadow: var(--shadow);
    display: grid;
    gap: 2px;
  }
  .fb {
    display: grid;
    gap: 4px;
    padding: 4px 6px 8px;
    border-bottom: 1px solid var(--line-2);
    margin-bottom: 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-2);
  }
  .fb input {
    padding: 6px 8px;
    border-radius: var(--r-ctl);
    border: 1px solid var(--line);
    background: var(--raised);
    color: var(--ink);
    font-size: 13px;
    font-weight: 400;
  }
  .grp {
    padding: 6px 6px 2px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--ink-3);
  }
  .item {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    align-items: center;
    padding: 7px 8px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--ink);
    text-align: left;
    font-size: 14px;
  }
  .item:hover,
  .item:focus-visible {
    background: var(--raised);
    outline: none;
  }
  .item code {
    font-size: 11.5px;
    color: var(--ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 55%;
  }
</style>
