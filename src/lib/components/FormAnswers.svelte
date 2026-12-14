<script>
  // A pre-call form someone filled in: its tag (qualified or not, and why), every question and answer
  // as they sent it, and marking it reviewed. Answers are shown as plain text, never as HTML.
  import { invalidateAll } from '$app/navigation';
  import { toast } from '$lib/toast.svelte.js';
  import { relative } from '$lib/fmt.js';

  // form: { id, submittedAt, tag, tagWhy, status, matchedBy, answers }; onchange: after a change
  let { form, open = true, onchange = () => {} } = $props();
  const TAGS = { not: ['Not qualified', 'red'], check: ['Check on the call', 'yellow'], ok: ['Qualified', 'green'] };
  const tag = $derived(TAGS[form.tag]);
  let showAll = $state(open);
  let busy = $state(false);

  async function patch(body, msg) {
    busy = true;
    try {
      const r = await fetch(`/api/form-answers/${encodeURIComponent(form.id)}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || 'Could not save');
      toast(msg);
      onchange();
      await invalidateAll();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      busy = false;
    }
  }
</script>

<div class="fa" class:new={form.status === 'new'}>
  <div class="top">
    {#if tag}<span class="tag t-{tag[1]}"><span class="dot"></span>{tag[0]}{#if form.tagWhy}<span class="why">· {form.tagWhy}</span>{/if}</span>{/if}
    {#if form.status === 'new'}<span class="newb">New</span>{/if}
    <span class="faint small">Sent {relative(form.submittedAt)}{form.matchedBy === 'name' ? ' · matched by name only, check it is them' : ''}</span>
  </div>
  {#if showAll}
    <dl>
      {#each form.answers as x}
        <div><dt>{x.q}</dt><dd class:none={!x.a}>{x.a || 'No answer'}</dd></div>
      {/each}
    </dl>
  {/if}
  <div class="acts">
    {#if !open}<button class="btn small ghost" onclick={() => (showAll = !showAll)}>{showAll ? 'Hide answers' : `Show answers (${form.answers.length})`}</button>{/if}
    {#if form.status === 'new'}
      <button class="btn small primary" disabled={busy} onclick={() => patch({ status: 'reviewed' }, 'Marked reviewed')}>Mark reviewed</button>
    {:else}
      <button class="btn small ghost" disabled={busy} onclick={() => patch({ status: 'new' }, 'Back to review')}>Mark as new</button>
    {/if}
    {#if form.matchedBy !== 'manual'}
      <button class="btn small ghost" disabled={busy} onclick={() => patch({ callId: null }, 'Taken off this call. It is in Not matched on the Bookings tab.')}>Not this person</button>
    {/if}
  </div>
</div>

<style>
  .fa {
    display: grid;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid var(--line-2);
    background: var(--raised, #fff);
  }
  .fa.new {
    border-color: color-mix(in srgb, var(--blue) 45%, var(--line-2));
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--blue) 10%, transparent);
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    align-items: center;
  }
  .tag {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    padding: 3px 10px;
    border-radius: 999px;
    background: var(--tone-soft);
    font-weight: 700;
    font-size: 13px;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--tone);
  }
  .why {
    font-weight: 600;
  }
  .newb {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--blue);
  }
  .small {
    font-size: 12.5px;
  }
  dl {
    margin: 0;
    display: grid;
    gap: 8px;
  }
  dt {
    font-size: 12.5px;
    color: var(--ink-3, var(--ink));
    opacity: 0.85;
  }
  dd {
    margin: 1px 0 0;
    font-weight: 600;
    font-size: 14px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  dd.none {
    font-weight: 400;
    font-style: italic;
    opacity: 0.6;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
</style>
