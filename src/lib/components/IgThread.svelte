<script>
  // One Instagram conversation: the messages and a reply box. Used on the Inbox and on a lead's page.
  import { onMount, tick } from 'svelte';
  import Icon from './Icon.svelte';
  import { dictate } from '$lib/dictate.js';
  import { toast } from '$lib/toast.svelte.js';

  let { peer, initial = null, compact = false, onchange = () => {} } = $props();

  let t = $state(initial);
  let draft = $state('');
  let busy = $state(false);
  let list = $state();
  let lastPeer = null;
  // photos, videos and links come live from Instagram when the chat opens (they aren't stored)
  let live = $state({});
  let liveFor = null;
  async function loadMedia() {
    if (!t?.messages.some((m) => m.kinds?.length)) return;
    const key = `${peer}|${t.messages.filter((m) => m.kinds?.length).length}`;
    if (liveFor === key) return;
    liveFor = key;
    const r = await fetch(`/api/instagram/media?peer=${encodeURIComponent(peer)}`).catch(() => null);
    if (r?.ok) live = (await r.json()).media || {};
  }

  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const stamp = (iso) => {
    const d = new Date(iso);
    const today = new Date().toDateString() === d.toDateString();
    return d.toLocaleString(undefined, today ? { hour: 'numeric', minute: '2-digit', timeZone: tz } : { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz });
  };
  function left(until) {
    const ms = Date.parse(until) - Date.now();
    if (ms <= 0) return '';
    const h = Math.floor(ms / 36e5);
    return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : h >= 1 ? `${h}h` : `${Math.max(1, Math.round(ms / 6e4))}m`;
  }

  async function load(read = true) {
    if (!peer) return;
    const r = await fetch(`/api/instagram/thread?peer=${encodeURIComponent(peer)}${read ? '' : '&read=0'}`);
    if (!r.ok) return;
    const j = await r.json();
    const grew = !t || j.messages.length !== t.messages.length;
    t = j;
    loadMedia();
    if (grew) {
      await tick();
      if (list) list.scrollTop = list.scrollHeight;
      onchange();
    }
  }

  $effect(() => {
    if (peer !== lastPeer) {
      lastPeer = peer;
      if (!initial || initial.peer !== peer) t = null;
      draft = '';
      live = {};
      liveFor = null;
      load(!compact);
    }
  });

  onMount(() => {
    if (list) list.scrollTop = list.scrollHeight;
    loadMedia();
    // new messages come in through the webhook; check every 10 seconds while this is on screen
    const i = setInterval(() => document.visibilityState === 'visible' && load(!compact), 10000);
    return () => clearInterval(i);
  });

  async function send() {
    const text = draft.trim();
    if (!text || busy) return;
    busy = true;
    try {
      const r = await fetch('/api/instagram/thread', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ peer, text }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not send');
      draft = '';
      await load(true);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      busy = false;
    }
  }
  function onkey(e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send();
    }
  }
</script>

<div class="ig" class:compact>
  {#if !t}
    <p class="faint pad">Loading…</p>
  {:else}
    <ol class="msgs" bind:this={list} aria-label="Messages with {t.handle || 'them'}">
      {#each t.messages as m, i (m.id)}
        {#if i === 0 || Date.parse(m.at) - Date.parse(t.messages[i - 1].at) > 36e5}
          <li class="when">{stamp(m.at)}</li>
        {/if}
        {@const media = live[m.id]?.length ? live[m.id] : null}
        <li class="m" class:me={m.fromMe} class:media={media && !m.text} title={stamp(m.at)}>
          {#if !media && m.kinds?.length}
            {#if live[m.id]}
              <a class="att link" href="https://www.instagram.com/direct/inbox/" target="_blank" rel="noopener"><Icon name="external" size={14} /><span>{m.kinds.map((k) => k.label).join(', ')}: open it in Instagram</span></a>
            {:else}
              <span class="att pending"><Icon name={m.kinds[0].type === 'video' || m.kinds[0].type === 'audio' ? 'record' : 'external'} size={14} />{m.kinds.map((k) => k.label).join(', ')}</span>
            {/if}
          {/if}
          {#each media || [] as a}
            {#if a.type === 'image' || a.type === 'animated_image' || a.type === 'sticker'}
              <a class="att img" href={a.url} target="_blank" rel="noopener"><img src={a.preview || a.url} alt={a.label} loading="lazy" referrerpolicy="no-referrer" /></a>
            {:else if a.type === 'video'}
              <!-- svelte-ignore a11y_media_has_caption -->
              <video class="att vid" src={a.url} poster={a.preview || undefined} controls preload="metadata"></video>
            {:else if a.type === 'audio'}
              <audio class="att aud" src={a.url} controls preload="none"></audio>
            {:else}
              <a class="att link" href={a.url} target="_blank" rel="noopener"><Icon name="external" size={14} /><span>{a.label}{a.title ? `: ${a.title}` : ''}</span></a>
            {/if}
          {/each}
          {#if m.text}<span class="txt">{m.text}</span>{/if}
        </li>
      {:else}
        <li class="faint pad">No messages yet.</li>
      {/each}
    </ol>
    {#if t.window.open}
      <form class="reply" onsubmit={(e) => (e.preventDefault(), send())}>
        <label class="field">
          <span class="sr-only">Reply</span>
          <textarea use:dictate bind:value={draft} onkeydown={onkey} rows="2" maxlength="1000" placeholder="Reply to {t.handle || 'them'}"></textarea>
        </label>
        <button class="btn primary" disabled={busy || !draft.trim()} title="Send (Enter)"><Icon name="send" size={16} /><span class="lbl">Send</span></button>
      </form>
      <p class="note faint">
        {#if t.window.agent}
          Past the usual 24 hours: replies go as a support reply (human agent) for {left(t.window.until)} more.
        {:else}
          You can reply for {left(t.window.until)} more. Instagram allows replies within 24 hours of their last message.
        {/if}
      </p>
    {:else}
      <p class="closed"><Icon name="lock" size={15} />Instagram only lets you reply within 24 hours of their last message. When they message you again you can reply here.</p>
    {/if}
  {/if}
</div>

<style>
  .ig {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto auto;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    min-height: 0;
    height: 100%;
  }
  .pad {
    padding: 12px 0;
  }
  .msgs {
    list-style: none;
    margin: 0;
    padding: 4px 2px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    overflow-y: auto;
    min-height: 0;
  }
  .compact .msgs {
    max-height: 340px;
  }
  .when {
    align-self: center;
    font-size: 12px;
    color: var(--ink-3);
    margin: 8px 0 2px;
  }
  .m {
    max-width: min(78%, 520px);
    padding: 8px 12px;
    border-radius: 16px 16px 16px 4px;
    background: var(--raised);
    border: 1px solid var(--line-2);
    color: var(--ink);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    line-height: 1.4;
    font-size: 15px;
  }
  .m {
    display: grid;
    gap: 6px;
  }
  .m.media {
    padding: 4px;
    background: none;
    border-color: transparent;
  }
  .att.img img {
    display: block;
    max-width: min(260px, 100%);
    max-height: 320px;
    border-radius: 12px;
    object-fit: cover;
  }
  .att.pending {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    font-size: 14px;
    color: var(--ink-3);
    font-style: italic;
  }
  .m.me .att.pending {
    color: rgb(255 255 255 / 0.85);
  }
  .att.vid {
    width: min(280px, 100%);
    border-radius: 12px;
    background: #000;
  }
  .att.aud {
    width: min(260px, 100%);
  }
  .att.link {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--iron-soft);
    color: var(--ink);
    text-decoration: none;
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  .m.me .att.link {
    background: rgb(255 255 255 / 0.18);
    color: #fff;
  }
  .m.me {
    align-self: flex-end;
    border-radius: 16px 16px 4px 16px;
    background: var(--blue);
    border-color: transparent;
    color: #fff;
  }
  .reply {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
    align-items: end;
  }
  .reply textarea {
    min-height: 0;
    resize: none;
  }
  .reply .btn {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    height: 42px;
  }
  .note {
    margin: 0;
    font-size: 12.5px;
  }
  .closed {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    margin: 0;
    padding: 10px 12px;
    border-radius: var(--r-ctl);
    background: var(--iron-soft);
    color: var(--ink-2);
    font-size: 13.5px;
  }
  @media (max-width: 520px) {
    .reply .btn .lbl {
      display: none;
    }
  }
</style>
