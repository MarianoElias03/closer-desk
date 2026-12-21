<script>
  // The Text button on a lead: their text conversation in a box over the page, with a reply box.
  import { fade, fly } from 'svelte/transition';
  import Icon from './Icon.svelte';
  import SmsThread from './SmsThread.svelte';
  import { leadName } from '$lib/leads.js';

  let { lead, onclose } = $props();
  const onkey = (e) => e.key === 'Escape' && (e.preventDefault(), onclose());
</script>

<svelte:window onkeydown={onkey} />

<div class="scrim" transition:fade={{ duration: 150 }} role="presentation" onclick={onclose}></div>
<div class="dialog panel" role="dialog" aria-modal="true" aria-label="Text {leadName(lead)}" transition:fly={{ y: 20, duration: 200 }}>
  <header>
    <h3><Icon name="chat" size={18} />Text {leadName(lead)}<span class="faint num">{lead.phone}</span></h3>
    <span class="acts">
      <a class="btn small ghost" href="/inbox?tab=sms&with={encodeURIComponent(lead.phone)}">Open in Inbox</a>
      <button class="btn small ghost" onclick={onclose} aria-label="Close"><Icon name="x" size={16} /></button>
    </span>
  </header>
  <SmsThread peer={lead.phone} compact />
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: rgba(20, 30, 50, 0.4);
    z-index: 60;
  }
  .dialog {
    position: fixed;
    z-index: 61;
    left: 50%;
    top: 6vh;
    transform: translateX(-50%);
    width: min(560px, calc(100% - 24px));
    max-height: 88vh;
    overflow: auto;
    padding: 18px;
    display: grid;
    gap: 12px;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  h3 {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 8px;
    align-items: center;
    min-width: 0;
  }
  h3 .faint {
    font-size: 14px;
    font-weight: 500;
  }
  .acts {
    display: flex;
    gap: 6px;
  }
</style>
