<script>
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import CallViewer from '$lib/components/CallViewer.svelte';
  import { toast } from '$lib/toast.svelte.js';
  let { data } = $props();

  // guests leave notes under a screen name, remembered on this device
  const KEY = 'closerDesk.guestName';
  let name = $state('');
  $effect(() => {
    name = read(); // after load: the page is drawn on the server, which can't see this device's name
  });
  function read() {
    try {
      return localStorage.getItem(KEY) || '';
    } catch {
      return '';
    }
  }
  function remember(v) {
    name = v;
    try {
      v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY);
    } catch {}
  }
  async function addNote(fileId, at, text, picked) {
    const who = (picked ?? name).trim();
    if (!who) return toast('Pick a screen name first', 'error'), false;
    try {
      const r = await fetch(`/api/s/${encodeURIComponent(page.params.token)}/notes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: who, fileId, at, text })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not save the note');
      remember(who);
      toast('Note saved');
      await invalidateAll();
      return true;
    } catch (e) {
      toast(e.message, 'error');
      return false;
    }
  }
</script>

<svelte:head>
  <title>Call with {data.call.prospect} · Closer Desk</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main class="wrap">
  <p class="brand">Closer Desk <span class="faint">· shared call</span></p>
  <p class="guest small">
    {#if name}
      Leaving notes as <b>{name}</b>. <button class="link" onclick={() => remember('')}>Change name</button>
    {:else}
      Press <b>Note</b> on the player to leave a note at that moment. You'll pick a screen name first.
    {/if}
  </p>
  <CallViewer call={data.call} notes={data.notes} onaddnote={addNote} askName={!name} />
  <p class="faint small foot">Shared with you by {data.call.closer || 'a closer'}. Only people with this link can open it, and they can see the notes you leave.</p>
</main>

<style>
  .wrap {
    max-width: 860px;
    margin: 0 auto;
    padding: 28px 16px 48px;
  }
  .brand {
    margin: 0 0 18px;
    font-weight: 800;
    font-size: 14px;
  }
  .small {
    font-size: 12.5px;
  }
  .guest {
    margin: 0 0 12px;
    padding: 8px 12px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--blue) 8%, transparent);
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
  .foot {
    text-align: center;
  }
</style>
