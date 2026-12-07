<script>
  // A call recording: play/pause, skip, speed, and the transcript underneath following along.
  // The line being said is lit up and kept in view; click any line to play from there.
  import { tick } from 'svelte';
  import { toast } from '$lib/toast.svelte.js';

  // f: the file (url, kind, transcript); transcripts: the server can make them; ontranscribe: ask for one
  let { f, transcripts = false, ontranscribe = () => {} } = $props();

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
    if (el) el.currentTime = Number(e.currentTarget.value);
  }
  function keys(e) {
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === ' ' || e.key === 'k') (e.preventDefault(), toggle());
    else if (e.key === 'ArrowLeft' || e.key === 'j') (e.preventDefault(), skip(-10));
    else if (e.key === 'ArrowRight' || e.key === 'l') (e.preventDefault(), skip(10));
  }
  async function copyText() {
    try {
      await navigator.clipboard.writeText(segs.length ? segs.map((x) => `[${clock(x.start)}] ${x.text}`).join('\n') : tr.text);
      toast('Transcript copied');
    } catch {
      toast('Could not copy it', 'error');
    }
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
    <audio src={f.url} preload="metadata" bind:this={el} bind:paused bind:currentTime={t} bind:duration={dur}></audio>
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
    <input class="bar" type="range" min="0" max={dur || 0} step="0.1" value={t} oninput={seek} aria-label="Position" style:--p="{dur ? (t / dur) * 100 : 0}%" />
    <span class="time num faint">{clock(dur)}</span>
    <div class="speed" role="group" aria-label="Speed">
      <button class="ctl sm" onclick={() => setSpeed(-1)} disabled={speed === SPEEDS[0]} aria-label="Slower" title="Slower">−</button>
      <span class="rate num">{speed}×</span>
      <button class="ctl sm" onclick={() => setSpeed(1)} disabled={speed === SPEEDS.at(-1)} aria-label="Faster" title="Faster">+</button>
    </div>
  </div>

  {#if tr.status === 'done'}
    <div class="tr-head">
      <span class="k">Transcript</span>
      <span class="tr-acts">
        <label class="follow"><input type="checkbox" bind:checked={follow} />Follow along</label>
        <button class="btn small ghost" onclick={copyText}>Copy</button>
      </span>
    </div>
    <div class="tr" bind:this={box} onwheel={() => (lastWheel = Date.now())} ontouchmove={() => (lastWheel = Date.now())}>
      {#if segs.length}
        {#each segs as seg, i}
          <button class="line" class:now={i === cur} class:said={i < cur} data-i={i} onclick={() => jump(seg.start)} title="Play from here">
            <span class="ts num">{clock(seg.start)}</span><span>{seg.text}</span>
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
    flex: 1 1 140px;
    min-width: 100px;
    accent-color: var(--blue);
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
    justify-content: space-between;
    align-items: center;
  }
  .k {
    font-weight: 700;
    font-size: 13px;
  }
  .tr-acts {
    display: inline-flex;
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
    background: var(--bg, #f4f6fa);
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
