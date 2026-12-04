<script>
  // Recordings you downloaded (Zoom, phone, Fathom, a voice memo) attached to a call. Drop them in or
  // pick them; audio and video play right here, and you can download or remove them.
  import { tick } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import Icon from './Icon.svelte';
  import { toast } from '$lib/toast.svelte.js';

  let { call } = $props();

  let files = $state(null);
  let uploads = $state([]); // [{ name, pct }]
  let over = $state(false);
  let picker = $state(null);
  let playing = $state(null); // a video opened to watch
  let transcripts = $state(false); // the server can make transcripts
  let showTr = $state({}); // file id -> transcript open
  const players = {}; // file id -> <audio>/<video>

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
  $effect(() => {
    call.id;
    files = null;
    playing = null;
    showTr = {};
    load();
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
    showTr = { ...showTr, [f.id]: true };
    load();
  }
  const clock = (sec) => {
    const s = Math.floor(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
  };
  // click a line of the transcript: play the recording from there
  async function jump(f, sec) {
    if (f.kind === 'video') playing = f.id;
    await tick();
    const el = players[f.id];
    if (!el) return;
    el.currentTime = sec;
    el.play().catch(() => {});
  }
  async function copyText(f) {
    try {
      await navigator.clipboard.writeText(f.transcript.text);
      toast('Transcript copied');
    } catch {
      toast('Could not copy it', 'error');
    }
  }
  const mediaRef = (el, id) => {
    players[id] = el;
    return { destroy: () => players[id] === el && delete players[id] };
  };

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
    const picked = [...(list || [])];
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
    if (!confirm(`Remove ${f.name} from this call? The file is deleted from Closer Desk.`)) return;
    const r = await fetch(f.url, { method: 'DELETE' });
    if (!r.ok) return toast('Could not remove it', 'error');
    if (playing === f.id) playing = null;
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
    {#each files as f (f.id)}
      {@const tr = f.transcript}
      <div class="file">
        <div class="row">
          <span class="name">
            <Icon name={f.kind === 'video' ? 'video' : f.kind === 'audio' ? 'record' : 'list'} size={15} />
            <span class="nm" title={f.name}>{f.name}</span>
          </span>
          <span class="faint meta">{size(f.size)}, {when(f.createdAt)}</span>
          {#if f.kind === 'video'}<button class="btn small ghost" onclick={() => (playing = playing === f.id ? null : f.id)}>{playing === f.id ? 'Hide' : 'Watch'}</button>{/if}
          <a class="btn small ghost" href="{f.url}?download" title="Download"><Icon name="down" size={14} /></a>
          <button class="btn small ghost" onclick={() => remove(f)} title="Remove"><Icon name="x" size={14} /></button>
        </div>
        {#if f.kind === 'audio'}
          <audio src={f.url} controls preload="metadata" use:mediaRef={f.id}></audio>
        {:else if f.kind === 'video' && playing === f.id}
          <!-- svelte-ignore a11y_media_has_caption -->
          <video src={f.url} controls autoplay preload="metadata" use:mediaRef={f.id}></video>
        {/if}
        {#if f.kind !== 'file' && (transcripts || tr.status === 'done')}
          <div class="tr-bar">
            {#if tr.status === 'done'}
              <button class="btn small" onclick={() => (showTr = { ...showTr, [f.id]: !showTr[f.id] })}>{showTr[f.id] ? 'Hide transcript' : 'Transcript'}</button>
              {#if showTr[f.id]}<button class="btn small ghost" onclick={() => copyText(f)}>Copy</button>{/if}
            {:else if tr.status === 'queued' || tr.status === 'working'}
              <span class="faint small working"><span class="spin"></span>{tr.status === 'working' ? 'Writing the transcript (a few minutes for a long call)' : 'Transcript waiting its turn'}</span>
            {:else if tr.status === 'error'}
              <span class="err small">Transcript failed: {tr.error}</span>
              <button class="btn small" onclick={() => transcribe(f)}>Try again</button>
            {:else}
              <button class="btn small" onclick={() => transcribe(f)}>Get transcript</button>
            {/if}
          </div>
          {#if tr.status === 'done' && showTr[f.id]}
            <div class="tr">
              {#if tr.segments.length}
                {#each tr.segments as seg}
                  <p><button class="ts num" onclick={() => jump(f, seg.start)} title="Play from here">{clock(seg.start)}</button>{seg.text}</p>
                {/each}
              {:else}
                <p>{tr.text}</p>
              {/if}
            </div>
          {/if}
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
    <input type="file" multiple accept="audio/*,video/*,.m4a,.mp3,.wav,.mp4,.mov,.txt,.vtt,.pdf" bind:this={picker} onchange={(e) => (add(e.currentTarget.files), (e.currentTarget.value = ''))} hidden />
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
    gap: 8px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
  }
  .row {
    display: flex;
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
  .tr-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .working {
    display: inline-flex;
    gap: 8px;
    align-items: center;
  }
  .spin {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 2px solid var(--line);
    border-top-color: var(--blue);
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .err {
    color: var(--red);
  }
  .tr {
    max-height: 320px;
    overflow: auto;
    padding: 10px 12px;
    border-radius: 8px;
    background: var(--bg, #f4f6fa);
    font-size: 13.5px;
    line-height: 1.55;
  }
  .tr p {
    margin: 0 0 6px;
  }
  .ts {
    margin-right: 8px;
    padding: 0 6px;
    border: 0;
    border-radius: 4px;
    background: color-mix(in srgb, var(--blue) 12%, transparent);
    color: var(--blue);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .nm {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta {
    font-size: 12px;
    white-space: nowrap;
  }
  audio,
  video {
    width: 100%;
    border-radius: 8px;
  }
  video {
    max-height: 320px;
    background: #000;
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
