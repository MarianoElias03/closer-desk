<script>
  // Instagram automations (Automations page): welcome, keyword replies, comment-to-DM and a follow-up.
  import Icon from './Icon.svelte';
  import { dictate } from '$lib/dictate.js';
  import { toast } from '$lib/toast.svelte.js';
  import { ask } from '$lib/confirm.svelte.js';
  import { relative } from '$lib/fmt.js';
  import InsertField from './InsertField.svelte';

  let { ig, offers, offerId } = $props();
  let rules = $state(ig.rules);
  let editing = $state(null);
  let busy = $state(false);
  let replyEl = $state();
  // put a lead detail where the cursor is in the reply
  function insert(token) {
    const el = replyEl;
    const v = editing.reply || '';
    const [s, e] = el ? [el.selectionStart ?? v.length, el.selectionEnd ?? v.length] : [v.length, v.length];
    editing.reply = v.slice(0, s) + token + v.slice(e);
    requestAnimationFrame(() => {
      el?.focus();
      if (el) el.selectionStart = el.selectionEnd = s + token.length;
    });
  }

  const kindOf = (k) => ig.kinds.find((x) => x.key === k);
  const EXAMPLES = {
    welcome: 'Hey {firstName|there}! Thanks for reaching out. What’s the main thing you want help with right now?',
    keyword: 'Here’s the link to book a free call: https://…',
    comment: 'Hey! Here’s the info you asked for: https://…',
    followup: 'Just checking in {firstName|there}, did you still want to chat about this?'
  };
  function start(kind = 'welcome') {
    editing = { id: null, kind, name: '', keywords: '', reply: '', waitMinutes: 180, leadOffer: offerId, enabled: true };
  }
  async function save() {
    busy = true;
    try {
      const r = await fetch('/api/instagram/rules', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rule: editing }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not save');
      const i = rules.findIndex((x) => x.id === j.rule.id);
      rules = i >= 0 ? rules.map((x) => (x.id === j.rule.id ? j.rule : x)) : [...rules, j.rule];
      editing = null;
      toast('Saved');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      busy = false;
    }
  }
  async function toggle(r) {
    const res = await fetch('/api/instagram/rules', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rule: { ...r, enabled: !r.enabled } }) });
    if (res.ok) rules = rules.map((x) => (x.id === r.id ? { ...x, enabled: !r.enabled } : x));
  }
  async function remove(r) {
    if (!(await ask('This Instagram automation stops and is deleted.', { title: 'Delete it?' }))) return;
    await fetch(`/api/instagram/rules?id=${r.id}`, { method: 'DELETE' });
    rules = rules.filter((x) => x.id !== r.id);
    editing = null;
  }
  const waitWords = (m) => (m % 60 === 0 ? `${m / 60} hour${m === 60 ? '' : 's'}` : `${m} minutes`);
  const summary = (r) =>
    r.kind === 'keyword'
      ? `A DM says ${r.keywords.split(',').map((k) => `“${k.trim()}”`).join(' or ')}`
      : r.kind === 'comment'
        ? r.keywords
          ? `Someone comments ${r.keywords.split(',').map((k) => `“${k.trim()}”`).join(' or ')}`
          : 'Someone comments on a post'
        : r.kind === 'followup'
          ? `No reply ${waitWords(r.waitMinutes)} after their message`
          : 'Someone DMs you for the first time';
</script>

<section class="panel ig">
  <div class="head">
    <div>
      <h2><Icon name="chat" size={18} />Instagram</h2>
      <p class="muted small">Automatic replies on @{ig.username}. Instagram only allows replies within 24 hours of their message, so these answer people rather than message them first.</p>
    </div>
    {#if !editing}<button class="btn small primary" onclick={() => start()}><Icon name="plus" size={14} />New</button>{/if}
  </div>

  {#if editing}
    <form class="ed" onsubmit={(e) => (e.preventDefault(), save())}>
      <fieldset class="kinds">
        <legend class="sr-only">When</legend>
        {#each ig.kinds as k}
          <label class:on={editing.kind === k.key}>
            <input type="radio" name="igkind" value={k.key} bind:group={editing.kind} />
            <strong>{k.label}</strong><small>{k.help}</small>
          </label>
        {/each}
      </fieldset>
      {#if editing.kind === 'keyword' || editing.kind === 'comment'}
        <label class="field">Keywords <span class="faint">(comma between them{editing.kind === 'comment' ? '; blank for any comment' : ''})</span>
          <input bind:value={editing.keywords} placeholder={editing.kind === 'comment' ? 'INFO, link' : 'price, coaching, call'} />
        </label>
      {/if}
      {#if editing.kind === 'followup'}
        <label class="field">After
          <select bind:value={editing.waitMinutes}>
            {#each [30, 60, 120, 180, 360, 720, 1200] as m}<option value={m}>{waitWords(m)}</option>{/each}
          </select>
        </label>
      {/if}
      <label class="field">Reply
        <textarea use:dictate bind:this={replyEl} bind:value={editing.reply} rows="3" maxlength="1000" placeholder={EXAMPLES[editing.kind]}></textarea>
      </label>
      <div class="insrow">
        <InsertField kind="instagram" oninsert={insert} />
        <small class="faint">Their name and business come from their lead, when their @handle is one.</small>
      </div>
      <label class="field">Add them as a lead on
        <select bind:value={editing.leadOffer}>
          <option value={null}>Don't add them</option>
          {#each offers as o}<option value={o.id}>{o.name}</option>{/each}
        </select>
      </label>
      {#if editing.kind === 'comment'}<p class="faint small">Tick "comments" in your Meta app's webhook fields too, or comments won't reach Closer Desk.</p>{/if}
      <div class="acts">
        <button class="btn primary" disabled={busy}>{busy ? 'Saving' : 'Save'}</button>
        <button type="button" class="btn ghost" onclick={() => (editing = null)}>Cancel</button>
        {#if editing.id}<button type="button" class="btn ghost danger" onclick={() => remove(editing)}><Icon name="trash" size={14} />Delete</button>{/if}
      </div>
    </form>
  {/if}

  {#if rules.length}
    <ul class="rules">
      {#each rules as r (r.id)}
        <li class:off={!r.enabled}>
          <button class="sw" class:on={r.enabled} onclick={() => toggle(r)} aria-pressed={r.enabled} aria-label={r.enabled ? 'Switch off' : 'Switch on'}><span></span></button>
          <div class="txt">
            <strong>{kindOf(r.kind)?.label}</strong>
            <span class="muted small">{summary(r)}: “{r.reply.length > 90 ? r.reply.slice(0, 90) + '…' : r.reply}”</span>
            <span class="faint small">Sent {r.sent} time{r.sent === 1 ? '' : 's'}{r.runs[0] ? `, last ${relative(r.runs[0].at)}` : ''}{r.runs.find((x) => x.status === 'failed') ? `. Last problem: ${r.runs.find((x) => x.status === 'failed').reason}` : ''}</span>
          </div>
          <button class="btn small ghost" onclick={() => (editing = { ...r })}><Icon name="edit" size={14} />Edit</button>
        </li>
      {/each}
    </ul>
  {:else if !editing}
    <p class="faint small">None yet. Start with a welcome for first messages, or a keyword reply with your booking link.</p>
  {/if}
</section>

<style>
  .ig {
    padding: 18px 20px;
    display: grid;
    gap: 14px;
    margin-bottom: 18px;
  }
  .head {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    align-items: flex-start;
  }
  .head h2 {
    margin: 0 0 4px;
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 18px;
  }
  .head p {
    margin: 0;
  }
  .head .btn {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    flex: none;
  }
  .ed {
    display: grid;
    gap: 12px;
    padding: 14px;
    border-radius: var(--r-ctl);
    background: var(--raised);
    border: 1px solid var(--line-2);
  }
  .kinds {
    border: 0;
    padding: 0;
    margin: 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
    gap: 8px;
  }
  .kinds label {
    display: grid;
    gap: 2px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    cursor: pointer;
    font-size: 14px;
  }
  .kinds label.on {
    border-color: var(--blue);
    background: var(--blue-soft);
  }
  .kinds input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
  .kinds small {
    color: var(--ink-3);
    font-size: 12px;
  }
  .insrow {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-top: -4px;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .acts .danger {
    color: var(--red);
    display: inline-flex;
    gap: 6px;
    align-items: center;
  }
  .rules {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .rules li {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: 12px;
    align-items: center;
    padding: 10px 12px;
    border-radius: var(--r-ctl);
    background: var(--raised);
    border: 1px solid var(--line-2);
  }
  .rules li.off {
    opacity: 0.65;
  }
  .txt {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .txt span {
    overflow-wrap: anywhere;
  }
  .rules .btn {
    display: inline-flex;
    gap: 5px;
    align-items: center;
  }
  .sw {
    width: 38px;
    height: 22px;
    border-radius: 99px;
    border: 0;
    padding: 2px;
    background: var(--line);
    display: flex;
  }
  .sw span {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: #fff;
    transition: transform 0.15s;
  }
  .sw.on {
    background: var(--green);
  }
  .sw.on span {
    transform: translateX(16px);
  }
  .small {
    font-size: 13px;
  }
</style>
