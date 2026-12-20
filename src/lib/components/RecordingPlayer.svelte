<script>
  import { dictate } from '$lib/dictate.js';
  // A call recording: play/pause, skip, speed, and the transcript underneath following along.
  // The line being said is lit up and kept in view; click any line to play from there.
  import { tick } from 'svelte';
  import { toast } from '$lib/toast.svelte.js';
  import Icon from './Icon.svelte';

  // f: the file (url, kind, transcript); transcripts: the server can make them; ontranscribe: ask for one
  // notes: [{ id, at, text, author, team }] on this recording, shown on the bar and listed underneath
  // onaddnote(at, text): lets you add a note at the moment you're on (returns true when saved)
  // candelete(note) / ondeletenote(note): who may remove which note
  // askName: a guest with no screen name yet; the note box asks for one, and onaddnote gets it as a third argument
  let { f, transcripts = false, ontranscribe = () => {}, notes = [], onaddnote = null, candelete = () => false, ondeletenote = () => {}, askName = false } = $props();

  // each person's notes get their own colour: light enough for black text, with a stronger dot on the bar
  const HUES = [48, 205, 140, 280, 18, 330, 175, 95, 235, 0];
  function hueOf(n) {
    const k = n.guest ? `g:${String(n.author).toLowerCase()}` : `u:${n.userId}`;
    let h = 0;
    for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return HUES[h % HUES.length];
  }

  const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5];
  const KEY = 'closerDesk.playbackSpeed';
  let el = $state(null);
  let box = $state(null);
  let paused = $state(true);
  let t = $state(0);
  let dur = $state(0);
  let speed = $state(readSpeed());
  let follow = $state(true); // keep the line being said in view
  let showVideo = $state(false);
  let lastWheel = 0;

  function readSpeed() {
    try {
      const v = Number(localStorage.getItem(KEY));
      return SPEEDS.includes(v) ? v : 1;
    } catch {
      return 1;
    }
  }
  function setSpeed(dir) {
    const i = SPEEDS.indexOf(speed);
    speed = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, i + dir))];
    try {
      localStorage.setItem(KEY, String(speed));
    } catch {}
  }
  $effect(() => {
    if (el) el.playbackRate = speed;
  });

  const tr = $derived(f.transcript);
  const segs = $derived(tr.status === 'done' ? tr.segments : []);

  // ---- searching the transcript: matches are highlighted, Enter / the arrows step through them ----
  let q = $state('');
  let hit = $state(0); // which match is picked (0-based)
  const needle = $derived(q.trim().toLowerCase());
  const matches = $derived(needle.length < 2 ? [] : segs.map((s, i) => (s.text.toLowerCase().includes(needle) ? i : -1)).filter((i) => i >= 0));
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // a line split into [text, isMatch] pieces
  const parts = (text) => (needle.length < 2 ? [[text, false]] : text.split(new RegExp(`(${esc(q.trim())})`, 'gi')).filter(Boolean).map((p) => [p, p.toLowerCase() === needle]));
  function showMatch(n) {
    if (!matches.length) return;
    hit = (n + matches.length) % matches.length;
    lastWheel = Date.now(); // follow-along leaves it alone for a moment
    const line = box?.querySelector(`[data-i="${matches[hit]}"]`);
    if (line) box.scrollTo({ top: Math.max(0, line.offsetTop - box.clientHeight / 3), behavior: 'smooth' });
  }
  $effect(() => {
    needle;
    hit = 0;
    if (matches.length) queueMicrotask(() => showMatch(0));
  });
  function searchKeys(e) {
    if (e.key === 'Enter') (e.preventDefault(), showMatch(hit + (e.shiftKey ? -1 : 1)));
    else if (e.key === 'Escape') (e.preventDefault(), (q = ''));
  }
  // the line being said now (the last one that has started)
  const cur = $derived.by(() => {
    let lo = 0,
      hi = segs.length - 1,
      at = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (segs[m].start <= t + 0.05) (at = m), (lo = m + 1);
      else hi = m - 1;
    }
    return at;
  });
  // keep it in view inside the transcript box (not the whole panel), unless you just scrolled it
  $effect(() => {
    const i = cur;
    if (!follow || !box || i < 0 || Date.now() - lastWheel < 4000) return;
    const line = box.querySelector(`[data-i="${i}"]`);
    if (!line) return;
    const top = line.offsetTop; // .tr is the offset parent
    if (top < box.scrollTop + 20 || top > box.scrollTop + box.clientHeight - 60) box.scrollTo({ top: Math.max(0, top - box.clientHeight / 3), behavior: 'smooth' });
  });

  async function toggle() {
    if (f.kind === 'video') showVideo = true;
    await tick();
    if (!el) return;
    el.paused ? el.play().catch(() => {}) : el.pause();
  }
  function skip(s) {
    if (el) el.currentTime = Math.max(0, Math.min(dur || Infinity, el.currentTime + s));
  }
  async function jump(sec) {
    if (f.kind === 'video') showVideo = true;
    await tick();
    if (!el) return;
    lastWheel = 0;
    el.currentTime = sec;
    el.play().catch(() => {});
  }
  function seek(e) {
    if (!el) return;
    const v = Number(e.currentTarget.value);
    el.currentTime = v;
    // landing on a dot picks that note
    const near = dur ? timed.reduce((b, n) => (Math.abs(n.at - v) <= Math.max(2, dur * 0.008) && (!b || Math.abs(n.at - v) < Math.abs(b.at - v)) ? n : b), null) : null;
    activeId = near ? near.id : null;
  }
  function keys(e) {
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === ' ' || e.key === 'k') (e.preventDefault(), toggle());
    else if (e.key === 'ArrowLeft' || e.key === 'j') (e.preventDefault(), skip(-10));
    else if (e.key === 'ArrowRight' || e.key === 'l') (e.preventDefault(), skip(10));
  }
  async function copyText() {
    try {
      await navigator.clipboard.writeText(segs.length ? segs.map((x) => `[${clock(x.start)}]${x.speaker ? ` Speaker ${x.speaker}:` : ''} ${x.text}`).join('\n') : tr.text);
      toast('Transcript copied');
    } catch {
      toast('Could not copy it', 'error');
    }
  }
  // notes at a moment: the composer opens on the time you pressed it (and pauses so you can type)
  let noteAt = $state(null);
  let noteText = $state('');
  let noteBusy = $state(false);
  let guestName = $state('');
  const timed = $derived(notes.filter((n) => n.at != null).sort((a, b) => a.at - b.at));
  // the list: newest first, the one you picked (a dot or a note) on top, three until you ask for all
  const SHOW = 3;
  let activeId = $state(null);
  let showAll = $state(false);
  const ordered = $derived.by(() => {
    const byNew = [...notes].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || b.id - a.id);
    const i = byNew.findIndex((n) => n.id === activeId);
    if (i > 0) byNew.unshift(...byNew.splice(i, 1));
    return byNew;
  });
  const shown = $derived(showAll ? ordered : ordered.slice(0, SHOW));
  function pick(n) {
    activeId = n.id;
    if (n.at != null) jump(n.at);
  }
  function startNote() {
    noteAt = Math.round((t || 0) * 10) / 10;
    el?.pause();
  }
  async function saveNote(e) {
    e.preventDefault();
    if (!noteText.trim() || noteBusy || (askName && !guestName.trim())) return;
    noteBusy = true;
    const ok = await onaddnote(noteAt, noteText.trim(), askName ? guestName.trim() : undefined);
    noteBusy = false;
    if (ok) (noteText = ''), (noteAt = null);
  }
  /** Play from a moment (used by the notes list and from outside). */
  export function playFrom(sec) {
    return jump(sec);
  }
  const clock = (sec) => {
    const s = Math.floor(sec || 0);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
  };
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="player" onkeydown={keys}>
  {#if f.kind === 'video'}
    <!-- svelte-ignore a11y_media_has_caption -->
    <video
      class:hide={!showVideo}
      src={f.url}
      preload="metadata"
      bind:this={el}
      bind:paused
      bind:currentTime={t}
      bind:duration={dur}
      onclick={toggle}
    ></video>
  {:else}
    <!-- the whole recording loads in the background, so jumping around plays straight away -->
    <audio src={f.url} preload="auto" bind:this={el} bind:paused bind:currentTime={t} bind:duration={dur}></audio>
  {/if}

  <div class="controls">
    <button class="ctl" onclick={() => skip(-15)} title="Back 15 seconds" aria-label="Back 15 seconds"><span class="sk">-15</span></button>
    <button class="ctl play" onclick={toggle} aria-label={paused ? 'Play' : 'Pause'} title={paused ? 'Play (space)' : 'Pause (space)'}>
      {#if paused}
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" fill="currentColor" /></svg>
      {:else}
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor" /></svg>
      {/if}
    </button>
    <button class="ctl" onclick={() => skip(15)} title="Forward 15 seconds" aria-label="Forward 15 seconds"><span class="sk">+15</span></button>
    <span class="time num">{clock(t)}</span>
    <span class="barwrap">
      <input class="bar" type="range" min="0" max={dur || 0} step="0.1" value={t} oninput={seek} aria-label="Position" style:--p="{dur ? (t / dur) * 100 : 0}%" />
      {#if dur}
        {#each timed as n (n.id)}
          <button class="tick" class:on={n.id === activeId} style:--h={hueOf(n)} style:left="{Math.min(100, (n.at / dur) * 100)}%" onclick={() => pick(n)} title="{clock(n.at)} {n.author}: {n.text}" aria-label="Note at {clock(n.at)}"></button>
        {/each}
      {/if}
    </span>
    <span class="time num faint">{clock(dur)}</span>
    <div class="speed" role="group" aria-label="Speed">
      <button class="ctl sm" onclick={() => setSpeed(-1)} disabled={speed === SPEEDS[0]} aria-label="Slower" title="Slower">−</button>
      <span class="rate num">{speed}×</span>
      <button class="ctl sm" onclick={() => setSpeed(1)} disabled={speed === SPEEDS.at(-1)} aria-label="Faster" title="Faster">+</button>
    </div>
    {#if onaddnote}<button class="btn small addnote" onclick={startNote} title="Add a note at this moment"><Icon name="chat" size={14} />Note at {clock(t)}</button>{/if}
  </div>

  {#if noteAt != null}
    <form class="composer" onsubmit={saveNote}>
      {#if askName}
        <label class="gname">
          <span>Your screen name <span class="faint">(shown next to your notes)</span></span>
          <!-- svelte-ignore a11y_autofocus -->
          <input bind:value={guestName} maxlength="40" placeholder="e.g. Jay" required autofocus autocomplete="nickname" />
        </label>
      {/if}
      <span class="ts num">{clock(noteAt)}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <textarea use:dictate bind:value={noteText} rows="2" maxlength="2000" placeholder="What happened here? What should they say instead?" autofocus={!askName}
        onkeydown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && saveNote(e)}></textarea>
      <span class="cacts">
        <button class="btn small primary" disabled={noteBusy || !noteText.trim() || (askName && !guestName.trim())}>Save note</button>
        <button type="button" class="btn small ghost" onclick={() => ((noteAt = null), (noteText = ''))}>Cancel</button>
      </span>
    </form>
  {/if}

  {#if tr.status === 'done'}
    <div class="tr-head">
      <span class="k">Transcript</span>
      <span class="tr-acts">
        <span class="find" class:has={needle.length >= 2}>
          <Icon name="search" size={14} />
          <input bind:value={q} onkeydown={searchKeys} placeholder="Search the call" aria-label="Search the transcript" />
          {#if needle.length >= 2}
            <span class="cnt num">{matches.length ? `${hit + 1} of ${matches.length}` : 'None'}</span>
            <button class="nav" onclick={() => showMatch(hit - 1)} disabled={!matches.length} aria-label="Previous match"><Icon name="left" size={13} /></button>
            <button class="nav" onclick={() => showMatch(hit + 1)} disabled={!matches.length} aria-label="Next match"><Icon name="right" size={13} /></button>
            <button class="nav" onclick={() => (q = '')} aria-label="Clear search"><Icon name="x" size={13} /></button>
          {/if}
        </span>
        <label class="follow"><input type="checkbox" bind:checked={follow} />Follow along</label>
        <button class="btn small ghost" onclick={copyText}>Copy</button>
      </span>
    </div>
    <div class="tr" bind:this={box} onwheel={() => (lastWheel = Date.now())} ontouchmove={() => (lastWheel = Date.now())}>
      {#if segs.length}
        {#each segs as seg, i}
          <button class="line" class:now={i === cur} class:said={i < cur} class:found={matches[hit] === i} data-i={i} onclick={() => jump(seg.start)} title="Play from here">
            <span class="ts num">{clock(seg.start)}</span>{#if seg.speaker}<span class="spk sp-{seg.speaker.charCodeAt(0) % 5}" class:same={i > 0 && segs[i - 1].speaker === seg.speaker} title="Speaker {seg.speaker}">{seg.speaker}</span>{/if}<span>{#each parts(seg.text) as [p, m]}{#if m}<mark>{p}</mark>{:else}{p}{/if}{/each}</span>
          </button>
        {/each}
      {:else}
        <p>{tr.text}</p>
      {/if}
    </div>
  {:else if tr.status === 'queued' || tr.status === 'working'}
    <p class="faint small working"><span class="spin"></span>{tr.status === 'working' ? `Writing the transcript${tr.progress ? ` (${tr.progress}%)` : ''}. It shows here when done.` : 'Transcript waiting its turn'}</p>
  {:else if tr.status === 'error'}
    <p class="small"><span class="err">Transcript failed: {tr.error}</span> <button class="btn small" onclick={ontranscribe}>Try again</button></p>
  {:else if transcripts}
    <p class="small"><button class="btn small" onclick={ontranscribe}>Get transcript</button></p>
  {/if}

  {#if notes.length}
    <div class="tr-head">
      <span class="k">Notes <span class="faint num">{notes.length}</span></span>
    </div>
    <ul class="notes">
      {#each shown as n (n.id)}
        <li class:on={n.id === activeId} style:--h={hueOf(n)}>
          {#if n.at != null}<button class="ts num jump" onclick={() => pick(n)} title="Play from here">{clock(n.at)}</button>{:else}<span class="ts"></span>{/if}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div class="nb" class:go={n.at != null} onclick={() => n.at != null && pick(n)}>
            <span class="who">{n.author}{#if n.team}<span class="faint">&nbsp;· {n.team}</span>{/if}</span>
            <p>{n.text}</p>
          </div>
          {#if candelete(n)}<button class="btn small ghost del" onclick={() => ondeletenote(n)} title="Delete this note"><Icon name="trash" size={13} />Delete</button>{/if}
        </li>
      {/each}
    </ul>
    {#if notes.length > SHOW}
      <button class="btn small ghost more" onclick={() => (showAll = !showAll)}>{showAll ? 'Show fewer' : `Show ${notes.length - SHOW} more`}</button>
    {/if}
  {/if}
</div>

<style>
  .player {
    display: grid;
    gap: 8px;
  }
  video {
    width: 100%;
    max-height: 340px;
    border-radius: 8px;
    background: #000;
  }
  .hide {
    display: none;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    padding: 8px 10px;
    border-radius: 12px;
    background: var(--raised, #fff);
    border: 1px solid var(--line-2, var(--line));
  }
  .ctl {
    display: inline-grid;
    place-items: center;
    min-width: 34px;
    height: 34px;
    padding: 0 6px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--surface, transparent);
    color: var(--ink);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }
  .ctl:hover:not(:disabled) {
    border-color: var(--blue);
    color: var(--blue);
  }
  .ctl:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .play {
    width: 42px;
    height: 42px;
    background: var(--ink);
    color: var(--chalk, #fff);
    border-color: var(--ink);
  }
  .play:hover:not(:disabled) {
    background: var(--blue);
    border-color: var(--blue);
    color: #fff;
  }
  .sm {
    min-width: 28px;
    height: 28px;
    font-size: 16px;
  }
  .time {
    font-size: 12px;
    min-width: 38px;
    text-align: center;
  }
  .bar {
    accent-color: var(--blue);
  }
  .barwrap {
    position: relative;
    flex: 1 1 140px;
    min-width: 100px;
    display: flex;
    align-items: center;
  }
  .barwrap .bar {
    flex: 1;
    width: 100%;
  }
  .tick {
    position: absolute;
    top: -7px;
    width: 9px;
    height: 9px;
    margin-left: -4.5px;
    padding: 0;
    border: 2px solid var(--raised, #fff);
    border-radius: 50%;
    background: hsl(var(--h, 48) 80% 48%);
    cursor: pointer;
  }
  .tick:hover {
    transform: scale(1.3);
  }
  .tick.on {
    z-index: 1;
    width: 14px;
    height: 14px;
    top: -10px;
    margin-left: -7px;
    border-color: var(--ink);
    box-shadow: 0 0 0 3px hsl(var(--h, 48) 80% 48% / 0.35);
  }
  .notes li {
    transition: background 0.2s, box-shadow 0.2s;
  }
  .notes li.on {
    background: hsl(var(--h, 48) 90% 84%);
    box-shadow: inset 4px 0 0 hsl(var(--h, 48) 80% 40%), 0 0 0 1.5px hsl(var(--h, 48) 80% 40%);
  }
  .nb.go {
    cursor: pointer;
  }
  .more {
    justify-self: start;
  }
  .addnote {
    display: inline-flex;
    gap: 5px;
    align-items: center;
  }
  .composer {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 8px;
    padding: 10px;
    border: 1px solid var(--blue);
    border-radius: 10px;
  }
  .gname {
    grid-column: 1 / -1;
    display: grid;
    gap: 4px;
    font-size: 13px;
    font-weight: 600;
  }
  .gname input {
    font: inherit;
    font-weight: 400;
    max-width: 280px;
  }
  .composer textarea {
    width: 100%;
    min-width: 0;
    resize: vertical;
    font: inherit;
    font-size: 14px;
  }
  .cacts {
    grid-column: 2;
    display: flex;
    gap: 6px;
  }
  .notes {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  .notes li {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 8px 10px;
    border-radius: 10px;
    background: hsl(var(--h, 48) 90% 92%);
    color: #111;
  }
  .jump {
    border: 0;
    background: none;
    padding: 2px 0 0;
    cursor: pointer;
    text-align: left;
    font: inherit;
  }
  .nb {
    flex: 1;
    min-width: 0;
  }
  .who {
    font-size: 12px;
    font-weight: 700;
  }
  .nb p {
    margin: 2px 0 0;
    font-size: 14px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .del {
    flex: none;
  }
  .speed {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .rate {
    min-width: 40px;
    text-align: center;
    font-weight: 700;
    font-size: 13px;
  }
  .tr-head {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    justify-content: space-between;
    align-items: center;
  }
  .k {
    font-weight: 700;
    font-size: 13px;
  }
  /* searching the transcript */
  .find {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 30px;
    padding: 0 6px 0 8px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--raised, #fff);
    color: var(--ink-3);
  }
  .find:focus-within {
    border-color: var(--blue);
  }
  .find input {
    width: 120px;
    border: 0;
    outline: none;
    background: none;
    font: inherit;
    font-size: 13px;
    color: var(--ink);
  }
  .find.has input {
    width: 90px;
  }
  .cnt {
    font-size: 12px;
    white-space: nowrap;
  }
  .nav {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--ink-2);
    cursor: pointer;
  }
  .nav:hover:not(:disabled) {
    background: var(--iron-soft);
  }
  .nav:disabled {
    opacity: 0.4;
  }
  .line :global(mark) {
    background: #fde68a;
    color: inherit;
    border-radius: 3px;
    padding: 0 1px;
  }
  .line.found {
    box-shadow: inset 3px 0 0 #f59e0b;
  }
  .line.found :global(mark) {
    background: #f59e0b;
    color: #111;
  }
  .tr-acts {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
  }
  .follow {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    font-size: 12px;
    font-weight: 600;
    text-transform: none;
  }
  .tr {
    position: relative;
    max-height: 300px;
    overflow-y: auto;
    padding: 6px;
    border-radius: 10px;
    background: var(--iron-soft);
    font-size: 14px;
    line-height: 1.5;
  }
  .line {
    display: flex;
    gap: 10px;
    width: 100%;
    padding: 5px 8px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--ink-2, inherit);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background 0.2s, color 0.2s;
  }
  .line:hover {
    background: color-mix(in srgb, var(--blue) 6%, transparent);
  }
  .line.said {
    color: var(--ink-3, inherit);
  }
  .line.now {
    background: color-mix(in srgb, var(--blue) 14%, transparent);
    color: var(--ink);
    font-weight: 600;
  }
  /* who's speaking (AssemblyAI labels them A, B, ...): shown when it changes */
  .spk {
    flex: none;
    width: 20px;
    height: 20px;
    border-radius: 6px;
    display: inline-grid;
    place-items: center;
    font-size: 11px;
    font-weight: 800;
    color: #fff;
    margin-top: 1px;
  }
  .spk.same {
    visibility: hidden;
  }
  .sp-0 {
    background: #2563eb;
  }
  .sp-1 {
    background: #c2410c;
  }
  .sp-2 {
    background: #15803d;
  }
  .sp-3 {
    background: #7c3aed;
  }
  .sp-4 {
    background: #be185d;
  }
  .ts {
    flex: none;
    min-width: 40px;
    color: var(--blue);
    font-size: 12px;
    font-weight: 600;
    padding-top: 2px;
  }
  .small {
    margin: 0;
    font-size: 12.5px;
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
</style>
