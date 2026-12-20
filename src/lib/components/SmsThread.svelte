<script>
  // One text conversation (by phone number): messages and a reply box. Inbox > Texts, and a lead's page.
  import { onMount, tick } from 'svelte';
  import Icon from './Icon.svelte';
  import { dictate } from '$lib/dictate.js';
  import { toast } from '$lib/toast.svelte.js';

  let { peer, compact = false, onchange = () => {} } = $props();

  let t = $state(null);
  let draft = $state('');
  let busy = $state(false);
  let list = $state();
  let lastPeer = null;

  const stamp = (iso) => {
    const d = new Date(iso);
    return d.toLocaleString(undefined, new Date().toDateString() === d.toDateString() ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  };

  async function load(read = true) {
    if (!peer) return;
    const r = await fetch(`/api/phone/sms?peer=${encodeURIComponent(peer)}${read ? '' : '&read=0'}`);
    if (!r.ok) return;
    const j = await r.json();
    const grew = !t || j.messages.length !== t.messages.length;
    t = j;
    if (grew) {
      await tick();
      if (list) list.scrollTop = list.scrollHeight;
      onchange();
    }
  }
  $effect(() => {
    if (peer !== lastPeer) {
      lastPeer = peer;
      t = null;
      draft = '';
      load(!compact);
    }
  });
  onMount(() => {
    const i = setInterval(() => document.visibilityState === 'visible' && load(!compact), 10000);
    return () => clearInterval(i);
  });

  async function send() {
    const text = draft.trim();
    if (!text || busy) return;
    busy = true;
    try {
      const r = await fetch('/api/phone/sms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to: peer, text }) });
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

<div class="sms" class:compact>
  {#if !t}
    <p class="faint pad">Loading…</p>
  {:else}
    <ol class="msgs" bind:this={list} aria-label="Texts with {t.name}">
      {#each t.messages as m, i (m.id)}
        {#if i === 0 || Date.parse(m.at) - Date.parse(t.messages[i - 1].at) > 36e5}
          <li class="when">{stamp(m.at)}</li>
        {/if}
        <li class="m" class:me={m.fromMe} title={stamp(m.at)}>{m.text}</li>
      {:else}
        <li class="faint pad">No texts yet.{t.canSend && !t.blocked ? ' Send the first one below.' : ''}</li>
      {/each}
    </ol>
    {#if t.blocked}
      <p class="closed"><Icon name="lock" size={15} />They asked not to get texts. Switch SMS back on in their contact consent if they've said otherwise.</p>
    {:else if t.canSend}
      <form class="reply" onsubmit={(e) => (e.preventDefault(), send())}>
        <label class="field">
          <span class="sr-only">Text</span>
          <textarea use:dictate bind:value={draft} onkeydown={onkey} rows="2" maxlength="1600" placeholder="Text {t.name}"></textarea>
        </label>
        <button class="btn primary" disabled={busy || !draft.trim()} title="Send (Enter)"><Icon name="send" size={16} /><span class="lbl">Send</span></button>
      </form>
      <p class="note faint">From your {t.provider} number. {draft.length > 160 ? `${Math.ceil(draft.length / 153)} texts long.` : ''}</p>
    {:else}
      <p class="closed"><Icon name="phone" size={15} />Add a phone system that can text (Aircall, JustCall or Dialpad) under <a href="/integrations">Integrations</a> to send texts from here.</p>
    {/if}
  {/if}
</div>

<style>
  .sms {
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
    max-height: 300px;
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
  .m.me {
    align-self: flex-end;
    border-radius: 16px 16px 4px 16px;
    background: var(--green);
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
