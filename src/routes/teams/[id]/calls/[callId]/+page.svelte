<script>
  import { ask } from '$lib/confirm.svelte.js';
  import { invalidateAll } from '$app/navigation';
  import CallViewer from '$lib/components/CallViewer.svelte';
  import { toast } from '$lib/toast.svelte.js';

  let { data } = $props();
  const mine = $derived(data.ownerId === data.me);
  const api = $derived(`/api/teams/${data.team.id}/calls/${encodeURIComponent(data.call.id)}`);

  async function post(body) {
    try {
      const r = await fetch(api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'That did not work');
      return j;
    } catch (e) {
      toast(e.message, 'error');
      return null;
    }
  }
  async function addNote(fileId, at, text) {
    const j = await post({ action: 'note', fileId, at, text });
    if (j) await invalidateAll();
    return !!j;
  }
  // your own notes; the call's owner and team admins can remove any of the team's
  const candelete = (n) => n.teamId === data.team.id && (n.userId === data.me || mine || data.manager);
  async function deleteNote(n) {
    if (!(await ask('Delete this note?'))) return;
    if (await post({ action: 'remove-note', noteId: n.id })) invalidateAll();
  }
</script>

<svelte:head><title>Review: {data.call.prospect} · {data.team.name}</title></svelte:head>

<p class="back"><a href="/teams/{data.team.id}">{data.team.name}</a>{#if mine} · <a href="/calls/{encodeURIComponent(data.call.id)}">Your call page</a>{/if}</p>

{#if data.ask}
  <div class="ask panel">
    <b>{data.call.closer} asks:</b>
    <p>{data.ask}</p>
  </div>
{/if}
<p class="faint small tip">Press <b>Note</b> while it plays to leave feedback at that moment. {mine ? 'Your team' : data.call.closer} sees it on the yellow dots and gets a notification.</p>

<CallViewer call={data.call} notes={data.notes} onaddnote={addNote} {candelete} ondeletenote={deleteNote} />

<style>
  .back {
    margin: 0 0 10px;
    font-size: 14px;
  }
  .back a:first-child::before {
    content: '← ';
  }
  .ask {
    padding: 14px 18px;
    margin-bottom: 12px;
    border-left: 4px solid var(--blue);
  }
  .ask p {
    margin: 4px 0 0;
    white-space: pre-wrap;
  }
  .small {
    font-size: 12.5px;
  }
  .tip {
    margin: 0 0 14px;
  }
</style>
