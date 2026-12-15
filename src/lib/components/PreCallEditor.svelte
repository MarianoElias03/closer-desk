<script>
  // Set up an offer's pre-call box: the boxes you fill in, the sums worked out from them, and the
  // questions to ask on the call. Saved on the offer, so every lead on it gets the same box.
  import Icon from './Icon.svelte';
  import { UNITS, CLASSIC, BLANK, checkFormula, cleanConfig } from '$lib/precall.js';

  // config: the offer's setup; onsave(config) saves it (returns true when saved); oncancel backs out
  let { config, onsave, oncancel } = $props();

  const copy = (c) => JSON.parse(JSON.stringify(c));
  let c = $state(copy(config.items.length ? config : CLASSIC));
  let busy = $state(false);
  let err = $state('');

  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'item';
  function add(kind) {
    const base = kind === 'calc' ? 'Result' : kind === 'question' ? 'Question' : 'Number';
    let id = slug(base);
    while (c.items.some((x) => x.id === id)) id += '_2';
    const it = { id, kind, label: '' };
    if (kind === 'input') it.unit = 'number';
    if (kind === 'calc') Object.assign(it, { unit: 'money', formula: '' });
    c.items = [...c.items, it];
  }
  const move = (i, d) => {
    const list = [...c.items];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    c.items = list;
  };
  const drop = (i) => (c.items = c.items.filter((_, j) => j !== i));
  // a new item's id follows its label until it's saved; saved ones keep theirs (sums use it)
  const saved = new Set(config.items.map((x) => x.id));
  function relabel(it) {
    if (saved.has(it.id)) return;
    let id = slug(it.label);
    while (c.items.some((x) => x !== it && x.id === id)) id += '_2';
    it.id = id;
  }
  const numbersBefore = (i) => c.items.slice(0, i).filter((x) => (x.kind === 'input' && x.unit !== 'text') || x.kind === 'calc');
  const insert = (it, id) => (it.formula = `${(it.formula || '').trimEnd()} {${id}}`.trim());
  const problem = (it, i) => (it.kind === 'calc' && it.formula?.trim() ? checkFormula(it.formula, c.items.slice(0, i)) : it.kind === 'calc' ? 'Write the sum' : null);
  const problems = $derived(c.items.map((it, i) => problem(it, i)));

  async function save() {
    err = '';
    try {
      const clean = cleanConfig({ ...c, enabled: true, classic: config.classic });
      busy = true;
      if (await onsave(clean)) return;
    } catch (e) {
      err = e.message;
    } finally {
      busy = false;
    }
  }
  const KIND = { input: 'Box to fill in', calc: 'Sum', question: 'Call question' };
</script>

<div class="ed">
  <label class="field">Title<input bind:value={c.title} maxlength="60" /></label>
  <label class="field">What it's for<input bind:value={c.intro} maxlength="300" placeholder="Shown under the title, and in the PDF" /></label>

  <ol class="items">
    {#each c.items as it, i (i)}
      <li class:calc={it.kind === 'calc'} class:q={it.kind === 'question'}>
        <div class="top">
          <span class="kind">{KIND[it.kind]}</span>
          <span class="moves">
            <button type="button" class="btn small ghost" onclick={() => move(i, -1)} disabled={i === 0} aria-label="Move up"><Icon name="left" size={13} /></button>
            <button type="button" class="btn small ghost" onclick={() => move(i, 1)} disabled={i === c.items.length - 1} aria-label="Move down"><Icon name="right" size={13} /></button>
            <button type="button" class="btn small ghost del" onclick={() => drop(i)} aria-label="Delete"><Icon name="trash" size={14} /></button>
          </span>
        </div>
        <div class="row">
          <input class="lbl" bind:value={it.label} oninput={() => relabel(it)} maxlength="120"
            placeholder={it.kind === 'question' ? 'e.g. Who else is part of the decision?' : it.kind === 'calc' ? 'e.g. Lost each year' : 'e.g. Missed calls a week'} aria-label="Label" />
          {#if it.kind !== 'question'}
            <select bind:value={it.unit} aria-label="Shown as">
              {#each UNITS.filter(([u]) => it.kind === 'input' || u !== 'text') as [u, l]}<option value={u}>{l}</option>{/each}
            </select>
          {/if}
        </div>
        {#if it.kind === 'calc'}
          <input class="formula" bind:value={it.formula} placeholder="e.g. {'{calls}'} * {'{rate}'} * {'{value}'} * 52" aria-label="Sum" />
          {#if numbersBefore(i).length}
            <div class="ins">
              <span class="faint small">Add:</span>
              {#each numbersBefore(i) as b}<button type="button" class="chip" onclick={() => insert(it, b.id)}>{b.label || b.id}</button>{/each}
              <span class="faint small">then + − × ÷ with * and /</span>
            </div>
          {:else}
            <p class="faint small">Add a number box above this first, so the sum has something to use.</p>
          {/if}
          {#if problems[i]}<p class="bad small">{problems[i]}</p>{/if}
          <label class="tick"><input type="checkbox" bind:checked={it.big} />Show this one big</label>
        {:else if it.kind === 'question'}
          <label class="tick"><input type="checkbox" bind:checked={it.share} />Put the answer in the PDF and email</label>
        {:else if it.unit === 'percent'}
          <p class="faint small">Percent boxes count as a fraction in sums, so 30% is 0.3.</p>
        {/if}
      </li>
    {/each}
  </ol>
  {#if !c.items.length}<p class="faint small">Nothing in it yet. Add a box to fill in, a sum, or a question to ask on the call.</p>{/if}

  <div class="adds">
    <button type="button" class="btn small" onclick={() => add('input')}><Icon name="plus" size={14} />Box to fill in</button>
    <button type="button" class="btn small" onclick={() => add('calc')}><Icon name="plus" size={14} />Sum</button>
    <button type="button" class="btn small" onclick={() => add('question')}><Icon name="plus" size={14} />Call question</button>
  </div>
  <p class="faint small">Start from: <button type="button" class="link" onclick={() => (c = copy(CLASSIC))}>missed calls</button> · <button type="button" class="link" onclick={() => (c = copy(BLANK))}>blank</button></p>

  {#if err}<p class="bad small">{err}</p>{/if}
  <div class="acts">
    <button type="button" class="btn small ghost" onclick={oncancel} disabled={busy}>Cancel</button>
    <button type="button" class="btn small primary" onclick={save} disabled={busy || problems.some(Boolean)}>{busy ? 'Saving' : 'Save for this offer'}</button>
  </div>
</div>

<style>
  .ed {
    display: grid;
    gap: 10px;
  }
  .items {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .items li {
    display: grid;
    gap: 6px;
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--raised, #fff);
  }
  .items li.calc {
    border-color: color-mix(in srgb, var(--blue) 40%, var(--line));
  }
  .items li.q {
    border-style: dashed;
  }
  .top {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .kind {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--ink-3);
  }
  .moves {
    display: inline-flex;
    gap: 2px;
  }
  .moves :global(svg) {
    transform: rotate(90deg);
  }
  .del {
    color: var(--red);
  }
  .del :global(svg) {
    transform: none !important;
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px;
  }
  .items input,
  .items select,
  .ed > .field input {
    font: inherit;
    font-size: 14px;
    padding: 7px 9px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--raised, #fff);
    color: var(--ink);
    min-width: 0;
  }
  .formula {
    font-family: ui-monospace, monospace !important;
    font-size: 13px !important;
  }
  .ins {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    align-items: center;
  }
  .chip {
    padding: 3px 8px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: none;
    color: inherit;
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .chip:hover {
    border-color: var(--blue);
    color: var(--blue);
  }
  .tick {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    font-size: 13px;
  }
  .adds,
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .acts {
    justify-content: flex-end;
  }
  .small {
    margin: 0;
    font-size: 12.5px;
  }
  .bad {
    color: var(--red);
  }
  .link {
    border: 0;
    padding: 0;
    background: none;
    color: var(--blue);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
</style>
