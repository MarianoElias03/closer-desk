<script>
  import { dictate } from '$lib/dictate.js';
  // A guest reviews a shared call against the closer's flow: each part of the call scored out of 10
  // with a note on why, under their screen name. Parts they didn't hear can be left unscored.
  import { PHASES } from '$lib/closerFlow.js';
  import { toast } from '$lib/toast.svelte.js';

  // flow: [{ key, goal, steps }] from the closer; name: their screen name (if they've picked one);
  // onsave(body): sends it (returns true when saved); oncancel: backs out
  let { flow = [], name = '', onsave, oncancel } = $props();

  let who = $state(name);
  let scores = $state({});
  let notes = $state({});
  let summary = $state('');
  let busy = $state(false);
  let open = $state(null); // the part whose steps are showing
  const guide = (key) => flow.find((p) => p.key === key);
  const scored = $derived(PHASES.filter((p) => scores[p.key] != null));
  const missing = $derived(scored.find((p) => !String(notes[p.key] || '').trim()));
  const ready = $derived(who.trim() && scored.length && !missing);

  function pick(key, n) {
    scores = { ...scores, [key]: scores[key] === n ? null : n };
  }
  async function submit(e) {
    e.preventDefault();
    if (!who.trim()) return toast('Pick a screen name first', 'error');
    if (!scored.length) return toast('Score at least one part of the call', 'error');
    if (missing) return toast(`Add a note on ${missing.label}`, 'error');
    busy = true;
    try {
      const s = Object.fromEntries(scored.map((p) => [p.key, scores[p.key]]));
      const n = Object.fromEntries(scored.map((p) => [p.key, notes[p.key].trim()]));
      if (await onsave({ name: who.trim(), scores: s, notes: n, summary: summary.trim() })) {
        scores = {};
        notes = {};
        summary = '';
      }
    } finally {
      busy = false;
    }
  }
  const tone = (s) => (s == null ? '' : s < 4 ? 'red' : s < 7 ? 'yellow' : 'green');
</script>

<form class="gr" onsubmit={submit}>
  <label class="field">Your name <span class="faint">(shown on your review)</span>
    <input bind:value={who} maxlength="40" placeholder="e.g. Jay" required autocomplete="nickname" />
  </label>
  <p class="faint small">Score each part of the call out of 10 and say why. Leave a part unscored if the call didn't get to it.</p>

  {#each PHASES as p (p.key)}
    {@const g = guide(p.key)}
    <div class="part" class:on={scores[p.key] != null}>
      <div class="ph">
        <span class="lbl">{p.label}</span>
        {#if g?.goal || g?.steps?.length}<button type="button" class="link" onclick={() => (open = open === p.key ? null : p.key)}>{open === p.key ? 'Hide' : "What's in it"}</button>{/if}
      </div>
      {#if open === p.key && g}
        <div class="guide">
          {#if g.goal}<p>{g.goal}</p>{/if}
          {#if g.steps?.length}<ul>{#each g.steps as s}<li>{s}</li>{/each}</ul>{/if}
        </div>
      {/if}
      <div class="nums" role="radiogroup" aria-label="{p.label} score">
        {#each Array.from({ length: 11 }, (_, i) => i) as n}
          <button type="button" role="radio" aria-checked={scores[p.key] === n} class="n t-{tone(n)}" class:sel={scores[p.key] === n} onclick={() => pick(p.key, n)}>{n}</button>
        {/each}
      </div>
      {#if scores[p.key] != null}
        <textarea rows="2" use:dictate bind:value={notes[p.key]} maxlength="1500" placeholder="Why {scores[p.key]}? What worked, what to change" aria-label="{p.label} note" required></textarea>
      {/if}
    </div>
  {/each}

  <label class="field">Overall thoughts <span class="faint">(optional)</span>
    <textarea rows="3" use:dictate bind:value={summary} maxlength="2000" placeholder="The one or two things that would change the result most"></textarea>
  </label>
  <div class="acts">
    {#if oncancel}<button type="button" class="btn small ghost" onclick={oncancel} disabled={busy}>Cancel</button>{/if}
    <button class="btn small primary" disabled={busy || !ready}>{busy ? 'Saving' : 'Save my review'}</button>
  </div>
</form>

<style>
  .gr {
    display: grid;
    gap: 10px;
  }
  .field input,
  .field textarea,
  .part textarea {
    width: 100%;
    font: inherit;
    font-size: 14px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--raised, #fff);
    color: var(--ink);
    resize: vertical;
  }
  .part {
    display: grid;
    gap: 6px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
  }
  .part.on {
    border-color: color-mix(in srgb, var(--blue) 45%, var(--line));
  }
  .ph {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }
  .lbl {
    font-weight: 700;
    font-size: 14px;
  }
  .guide {
    font-size: 13px;
    color: var(--ink-2);
    background: var(--iron-soft);
    border-radius: 8px;
    padding: 8px 10px;
  }
  .guide p {
    margin: 0 0 4px;
    font-weight: 600;
  }
  .guide ul {
    margin: 0;
    padding-left: 18px;
  }
  .nums {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .n {
    min-width: 32px;
    height: 32px;
    border-radius: 8px;
    border: 1px solid var(--line);
    background: var(--raised, #fff);
    color: var(--ink);
    font: inherit;
    font-weight: 700;
    font-size: 13px;
    cursor: pointer;
  }
  .n.sel {
    background: var(--tone, var(--blue));
    border-color: var(--tone, var(--blue));
    color: #fff;
  }
  .small {
    margin: 0;
    font-size: 12.5px;
  }
  .link {
    border: 0;
    padding: 0;
    background: none;
    color: var(--blue);
    font: inherit;
    font-size: 12.5px;
    text-decoration: underline;
    cursor: pointer;
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }
</style>
