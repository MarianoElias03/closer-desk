<script>
  import { dictate } from '$lib/dictate.js';
  // The lead side panel: who they are, a note box that adds to their timeline, and the timeline itself
  // (contacts, updates, notes and their calls). "Open full page" goes to the lead page.
  import { fade, fly } from 'svelte/transition';
  import { page } from '$app/state';
  import { goto, invalidateAll } from '$app/navigation';
  import { leadPanel, loadLead, closeLead } from '$lib/leadPanel.svelte.js';
  import { leadName, leadMode } from '$lib/leads.js';
  import { toast } from '$lib/toast.svelte.js';
  import LeadSummary from './LeadSummary.svelte';
  import LeadHistory from './LeadHistory.svelte';
  import Icon from './Icon.svelte';

  const d = $derived(leadPanel.data);
  let note = $state('');
  let busy = $state(false);

  // anything changed elsewhere (a contact logged in the timeline, a save): show it here too
  $effect(() => {
    page.data;
    if (leadPanel.open) loadLead();
  });

  async function addNote(e) {
    e.preventDefault();
    if (!note.trim() || busy) return;
    busy = true;
    try {
      const r = await fetch(`/api/leads/${leadPanel.id}/notes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: note }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not save the note');
      note = '';
      toast('Note added to their timeline');
      await loadLead();
      invalidateAll();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }
  function full() {
    const href = leadPanel.href;
    closeLead();
    goto(href);
  }
  const keys = (e) => leadPanel.open && e.key === 'Escape' && !e.target.closest('input, textarea, select') && closeLead();
</script>

<svelte:window onkeydown={keys} />

{#if leadPanel.open}
  <button class="scrim" aria-label="Close" onclick={closeLead} transition:fade={{ duration: 150 }}></button>
  <div class="sheet" role="dialog" aria-modal="true" aria-label="Lead" transition:fly={{ x: 420, duration: 220 }}>
    <header>
      <span class="faint small">{d?.offer?.name || 'Lead'}</span>
      <span class="acts">
        <button class="btn small" onclick={full}><Icon name="external" size={14} />Open full page</button>
        <button class="btn small ghost" onclick={closeLead} aria-label="Close"><Icon name="x" size={16} /></button>
      </span>
    </header>
    {#if leadPanel.error}
      <p class="err small">{leadPanel.error}</p>
    {:else if !d}
      <p class="faint small">Loading</p>
    {:else}
      <LeadSummary lead={d.lead} today={d.today} tz={d.tz} title="h2" showScore={d.offer?.scoreOn !== false} />
      <form class="note" onsubmit={addNote}>
        <label for="lead-note" class="k">Add a note</label>
        <textarea id="lead-note" use:dictate bind:value={note} rows="3" maxlength="2000" placeholder="What happened, what they said, what's next"
          onkeydown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && addNote(e)}></textarea>
        <span class="row"><span class="faint small">Goes on {leadName(d.lead)}'s timeline</span><button class="btn small primary" disabled={busy || !note.trim()}>Add note</button></span>
      </form>
      {#key d.lead.id}<LeadHistory lead={d.lead} tz={d.tz} today={d.today} reasons={d.reasons} mode={leadMode(d.offer)} transcripts={d.transcripts} />{/key}
    {/if}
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
    width: min(560px, 100vw);
    overflow-y: auto;
    display: grid;
    align-content: start;
    gap: 14px;
    padding: 16px 18px 28px;
    background: var(--iron-soft);
    border-left: 1px solid var(--line);
    box-shadow: -12px 0 32px rgb(10 15 30 / 0.12);
    /* one column that never grows past the panel (nothing scrolls sideways) */
    grid-template-columns: minmax(0, 1fr);
    overflow-x: hidden;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .acts {
    display: inline-flex;
    gap: 6px;
  }
  .note {
    display: grid;
    gap: 6px;
    padding: 12px;
    border-radius: 12px;
    background: var(--raised, #fff);
    border: 1px solid var(--line);
  }
  .note textarea {
    width: 100%;
    font: inherit;
    font-size: 14px;
    resize: vertical;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl, 8px);
    padding: 8px 10px;
    background: var(--raised, #fff);
    color: var(--ink);
  }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .k {
    font-size: 13px;
    font-weight: 700;
  }
  .small {
    margin: 0;
    font-size: 12.5px;
  }
  .err {
    color: var(--red);
  }
</style>
