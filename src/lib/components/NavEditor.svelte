<script>
  // Edit the sidebar: drag items (or use the arrow keys on the handle) to reorder, and show or hide them.
  // Today and Settings always stay. Saved to your account, so it's the same on every device.
  import Icon from './Icon.svelte';
  import { invalidateAll } from '$app/navigation';
  import { toast } from '$lib/toast.svelte.js';

  let { items, layout, ondone, compact = false } = $props();
  const LOCKED = ['/dashboard', '/settings'];

  let list = $state(items.map((n) => ({ ...n })));
  let hidden = $state([...(layout?.hidden || [])]);
  let drag = $state(null); // href being dragged
  let box = $state();
  let saving = $state(false);

  function down(e, href) {
    if (e.button !== 0) return;
    e.preventDefault();
    drag = href;
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (!drag) return;
    const rows = [...box.querySelectorAll('[data-href]')];
    const from = list.findIndex((n) => n.href === drag);
    let to = rows.findIndex((r) => {
      const b = r.getBoundingClientRect();
      return e.clientY < b.top + b.height / 2;
    });
    if (to === -1) to = rows.length - 1;
    else if (to > from) to -= 1;
    if (to !== from && to >= 0) {
      const [it] = list.splice(from, 1);
      list.splice(to, 0, it);
    }
  }
  const up = () => (drag = null);
  function key(e, i) {
    const j = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1;
    if (j < 0 || j >= list.length || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const [it] = list.splice(i, 1);
    list.splice(j, 0, it);
    queueMicrotask(() => box.querySelectorAll('.handle')[j]?.focus());
  }
  const toggle = (href) => (hidden = hidden.includes(href) ? hidden.filter((h) => h !== href) : [...hidden, href]);

  async function save(next) {
    saving = true;
    try {
      const r = await fetch('/api/settings/nav', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(next) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not save the sidebar');
      await invalidateAll();
      toast('Sidebar saved');
      ondone?.();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      saving = false;
    }
  }
</script>

<div class="ned" class:compact>
  <ul bind:this={box} onpointermove={move} onpointerup={up} onpointercancel={up}>
    {#each list as n, i (n.href)}
      <li data-href={n.href} class:dragging={drag === n.href} class:off={hidden.includes(n.href)}>
        <button class="handle" onpointerdown={(e) => down(e, n.href)} onkeydown={(e) => key(e, i)} aria-label="Move {n.label} (arrow keys)" title="Drag to move"><Icon name="list" size={15} /></button>
        <Icon name={n.icon} size={17} />
        <span class="lb">{n.label}</span>
        {#if LOCKED.includes(n.href)}
          <span class="faint small lock">Always shown</span>
        {:else}
          <label class="sw" title={hidden.includes(n.href) ? 'Hidden' : 'Shown'}>
            <input type="checkbox" checked={!hidden.includes(n.href)} onchange={() => toggle(n.href)} aria-label="Show {n.label}" />
            <span class="small">{hidden.includes(n.href) ? 'Hidden' : 'Shown'}</span>
          </label>
        {/if}
      </li>
    {/each}
  </ul>
  <div class="acts">
    <button class="btn small ghost" onclick={() => save({ order: [], hidden: ['/tasks'] })} disabled={saving}>Reset</button>
    {#if ondone}<button class="btn small ghost" onclick={ondone}>Cancel</button>{/if}
    <button class="btn small primary" onclick={() => save({ order: list.map((n) => n.href), hidden })} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
  </div>
</div>

<style>
  .ned {
    display: grid;
    gap: 10px;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 4px;
    touch-action: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px 6px 4px;
    border-radius: 10px;
    background: var(--raised);
    border: 1px solid var(--line-2);
    font-size: 14px;
  }
  li.dragging {
    border-color: var(--focus, var(--blue));
    box-shadow: 0 6px 18px -8px rgba(20, 30, 50, 0.4);
  }
  li.off .lb {
    color: var(--ink-3);
    text-decoration: line-through;
  }
  .lb {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .handle {
    border: 0;
    background: none;
    padding: 4px;
    color: var(--ink-3);
    cursor: grab;
    display: grid;
    touch-action: none;
  }
  .sw {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--ink-2);
  }
  .lock {
    font-size: 11.5px;
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 6px;
  }
  .compact li {
    font-size: 13.5px;
  }
  .compact .sw .small {
    display: none;
  }
</style>
