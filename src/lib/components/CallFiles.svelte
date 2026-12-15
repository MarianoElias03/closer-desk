<script>
  import { ask } from '$lib/confirm.svelte.js';
  // Recordings you downloaded (Zoom, phone, Fathom, a voice memo) attached to a call. Drop them in or
  // pick them; audio and video play right here, and you can download or remove them.
  import { untrack } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import Icon from './Icon.svelte';
  import RecordingPlayer from './RecordingPlayer.svelte';
  import { toast } from '$lib/toast.svelte.js';

  // notes (on the call page): every note on the call; each recording shows its own, and you can add more
  // rec: which recording to show (1-based) when the call has more than one; a call page shows one at a time
  let { call, rec = 1, notes = null, onaddnote = null, candelete = () => false, ondeletenote = () => {} } = $props();

  let files = $state(null);
  let uploads = $state([]); // [{ name, pct }]
  let over = $state(false);
  let picker = $state(null);
  let transcripts = $state(false); // the server can make transcripts

  async function load() {
    try {
      const r = await fetch(`/api/calls/${encodeURIComponent(call.id)}/files`);
      const j = r.ok ? await r.json() : { files: [] };
      files = j.files;
      transcripts = !!j.transcripts;
    } catch {
      files = [];
    }
  }
  // only a different call starts over: the same call's data refreshing keeps the players where they are
  const callId = $derived(call.id);
  $effect(() => {
    callId;
    files = null;
    untrack(load);
  });
  // while a transcript is being made, check back every few seconds
  const waiting = $derived(!!files?.some((f) => ['queued', 'working'].includes(f.transcript.status)));
  $effect(() => {
    if (!waiting) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  });

  async function transcribe(f) {
    const r = await fetch(f.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'transcribe' }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.message || 'Could not start the transcript', 'error');
    load();
  }
  const size = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(n >= 100 * 1024 ** 2 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const when = (iso) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });

  // one at a time, with progress (recordings can be big)
  function send(f) {
    return new Promise((resolve, reject) => {
      const u = { name: f.name, pct: 0 };
      uploads = [...uploads, u];
      const x = new XMLHttpRequest();
      x.open('POST', `/api/calls/${encodeURIComponent(call.id)}/files`);
      x.setRequestHeader('x-file-name', encodeURIComponent(f.name));
      x.setRequestHeader('content-type', f.type || 'application/octet-stream');
      x.upload.onprogress = (e) => e.lengthComputable && (uploads = uploads.map((v) => (v === u || v.name === u.name ? { ...v, pct: Math.round((e.loaded / e.total) * 100) } : v)));
      x.onload = () => {
        uploads = uploads.filter((v) => v.name !== u.name);
        let j = {};
        try {
          j = JSON.parse(x.responseText);
        } catch {}
        if (x.status < 300 && j.note) toast(`${f.name}: attached, but no transcript. ${j.note}`, 'error');
        x.status < 300 ? resolve(j.file) : reject(new Error(j.message || (x.status === 413 ? 'That file is too big' : 'Could not upload it')));
      };
      x.onerror = () => {
        uploads = uploads.filter((v) => v.name !== u.name);
        reject(new Error('The upload stopped. Check your connection and try again.'));
      };
      x.send(f);
    });
  }
  async function add(list) {
    const picked = [...(list || [])].slice(0, 1);
    if (!picked.length) return;
    const big = picked.find((f) => f.size > 2 * 1024 ** 3);
    if (big) return toast(`${big.name} is over 2 GB. Export it smaller (audio only is plenty).`, 'error');
    let done = 0;
    for (const f of picked) {
      try {
        await send(f);
        done++;
      } catch (e) {
        toast(`${f.name}: ${e.message}`, 'error');
      }
    }
    if (done) {
      toast(done === 1 ? 'Recording attached' : `${done} recordings attached`);
      await load();
      invalidateAll();
    }
  }
  async function remove(f) {
    if (!(await ask(`Delete ${f.name}? The recording is deleted from Closer Desk.`))) return;
    const r = await fetch(f.url, { method: 'DELETE' });
    if (!r.ok) return toast('Could not remove it', 'error');
    toast('Removed');
    await load();
    invalidateAll();
  }
  function drop(e) {
    e.preventDefault();
    over = false;
    add(e.dataTransfer?.files);
  }
</script>

<section class="files">
  <h3><Icon name="upload" size={17} /> Attached recordings</h3>
  {#if files === null}
    <p class="faint">Loading</p>
  {:else}
    {#each files.length > 1 ? [files[Math.min(files.length, Math.max(1, rec)) - 1]] : files as f (f.id)}
      <div class="file">
        <div class="row">
          <span class="name">
            <Icon name={f.kind === 'video' ? 'video' : f.kind === 'audio' ? 'record' : 'list'} size={15} />
            <span class="nm" title={f.name}>{f.name}</span>
          </span>
          <span class="faint meta">{size(f.size)}, {when(f.createdAt)}</span>
          <a class="btn small ghost" href="{f.url}?download" title="Download"><Icon name="down" size={14} /></a>
          <button class="btn small ghost del" onclick={() => remove(f)} title="Delete this recording"><Icon name="trash" size={15} />Delete</button>
        </div>
        {#if f.kind !== 'file'}
          <RecordingPlayer
            {f}
            {transcripts}
            ontranscribe={() => transcribe(f)}
            notes={notes ? notes.filter((n) => n.fileId === f.id) : []}
            onaddnote={onaddnote && ((at, text) => onaddnote(f.id, at, text))}
            {candelete}
            {ondeletenote}
          />
        {/if}
      </div>
    {/each}
    {#each uploads as u (u.name)}
      <div class="file up">
        <span class="nm">{u.name}</span>
        <div class="bar"><div style:width="{u.pct}%"></div></div>
        <span class="faint meta num">{u.pct}%</span>
      </div>
    {/each}
    <!-- a call page is one call, one recording: the drop box only shows until it has one -->
    {#if !files.length && !uploads.length}
    <button
      class="drop"
      class:over
      onclick={() => picker.click()}
      ondragover={(e) => (e.preventDefault(), (over = true))}
      ondragleave={() => (over = false)}
      ondrop={drop}
    >
      <Icon name="upload" size={16} />
      <span><strong>Attach a recording</strong> or drop it here</span>
      <span class="faint small">MP3, M4A, WAV, MP4, MOV and more, up to 2 GB</span>
    </button>
    {/if}
    <input type="file" accept="audio/*,video/*,.m4a,.mp3,.wav,.mp4,.mov,.txt,.vtt,.pdf" bind:this={picker} onchange={(e) => (add(e.currentTarget.files), (e.currentTarget.value = ''))} hidden />
  {/if}
</section>

<style>
  .files {
    display: grid;
    gap: 8px;
  }
  h3 {
    display: flex;
    gap: 8px;
    align-items: center;
    margin: 0;
  }
  .file {
    display: grid;
    min-width: 0;
    gap: 8px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
  }
  .row {
    display: flex;
    min-width: 0;
    gap: 6px;
    align-items: center;
  }
  .name {
    display: flex;
    gap: 6px;
    align-items: center;
    flex: 1;
    min-width: 0;
    font-weight: 600;
  }
  .nm {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .del {
    display: inline-flex;
    gap: 5px;
    align-items: center;
    color: var(--red);
    font-weight: 600;
  }
  .del:hover {
    background: color-mix(in srgb, var(--red) 10%, transparent);
    color: var(--red);
  }
  .meta {
    font-size: 12px;
    white-space: nowrap;
  }
  .up {
    grid-template-columns: minmax(0, 1fr) 120px auto;
    align-items: center;
    font-size: 13px;
  }
  .bar {
    height: 6px;
    border-radius: 3px;
    background: var(--line);
    overflow: hidden;
  }
  .bar div {
    height: 100%;
    background: var(--blue);
    transition: width 0.2s;
  }
  .drop {
    display: grid;
    justify-items: center;
    gap: 4px;
    padding: 14px;
    border: 1.5px dashed var(--line);
    border-radius: 10px;
    background: none;
    color: inherit;
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }
  .drop:hover,
  .drop.over {
    border-color: var(--blue);
    background: color-mix(in srgb, var(--blue) 6%, transparent);
  }
  .small {
    font-size: 12px;
  }
</style>
