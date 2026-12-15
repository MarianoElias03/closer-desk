<script>
  // What kind of call it was: a dialling (SDR) call, or a closing call scored against your closer flow.
  // type: 'sdr' | 'closing'; onchange(type)
  let { type = 'closing', onchange } = $props();
  let busy = $state(false);
  async function pick(t) {
    if (t === type || busy) return;
    busy = true;
    try {
      await onchange(t);
    } finally {
      busy = false;
    }
  }
</script>

<div class="ct">
  <span class="lbl">What kind of call</span>
  <div class="seg" role="radiogroup" aria-label="What kind of call">
    <button role="radio" aria-checked={type === 'sdr'} class:on={type === 'sdr'} disabled={busy} onclick={() => pick('sdr')}>Dialling (SDR)</button>
    <button role="radio" aria-checked={type === 'closing'} class:on={type === 'closing'} disabled={busy} onclick={() => pick('closing')}>Closing</button>
  </div>
  <span class="faint small">{type === 'closing' ? 'Scored against your closer flow.' : "Dialling calls aren't scored against your closer flow."}</span>
</div>

<style>
  .ct {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
  }
  .lbl {
    font-size: 13.5px;
    font-weight: 700;
  }
  .seg {
    display: inline-flex;
    gap: 4px;
    padding: 4px;
    border-radius: 12px;
    background: var(--iron-soft);
  }
  .seg button {
    border: 0;
    background: none;
    padding: 6px 12px;
    border-radius: 9px;
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-2);
    cursor: pointer;
  }
  .seg button.on {
    background: var(--raised);
    color: var(--ink);
    box-shadow: var(--shadow);
  }
  .small {
    font-size: 12.5px;
  }
</style>
