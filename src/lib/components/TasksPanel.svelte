<script>
  // Today > Tasks: everything you've set yourself to do, due ones first, with your next admin time.
  import { page } from '$app/state';
  import Icon from './Icon.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { taskState, markDone, refreshDue, remindLabel } from '$lib/tasks.svelte.js';
  import { dayKey } from '$lib/time.js';

  let tasks = $state(null);
  let title = $state('');
  let busy = $state(false);
  let showLater = $state(false);
  // this offer's tasks, or every offer's (remembered in this browser)
  let scope = $state(readScope());
  function readScope() {
    try {
      return localStorage.getItem('cd-tasks-scope') === 'all' ? 'all' : 'offer';
    } catch {
      return 'offer';
    }
  }
  function setScope(v) {
    scope = v;
    try {
      localStorage.setItem('cd-tasks-scope', v);
    } catch {}
  }
  const offerId = $derived(page.data.offer?.id);
  const multi = $derived((page.data.offers || []).length > 1);
  const tz = $derived(page.data.tz);
  const today = $derived(page.data.today);

  async function load() {
    const r = await fetch('/api/tasks');
    tasks = r.ok ? (await r.json()).tasks : [];
  }
  $effect(() => {
    void taskState.version;
    void taskState.due.length;
    load();
  });
  const groups = $derived.by(() => {
    const list = (tasks || []).filter((t) => !multi || scope === 'all' || t.offerId == null || t.offerId === offerId);
    return [
      { key: 'due', label: 'Due now', items: list.filter((t) => t.due) },
      { key: 'today', label: 'Later today', items: list.filter((t) => !t.due && dayKey(t.remindAt, tz) === today) },
      { key: 'later', label: 'Coming up', items: list.filter((t) => !t.due && dayKey(t.remindAt, tz) > today) }
    ].filter((g) => g.items.length);
  });
  // today first; what's coming up on later days folds away
  const todays = $derived(groups.filter((g) => g.key !== 'later'));
  const later = $derived(groups.find((g) => g.key === 'later'));
  const openToday = $derived(todays.reduce((n, g) => n + g.items.length, 0));

  // a quick task of your own, for your next admin time
  async function add(e) {
    e.preventDefault();
    if (!title.trim()) return;
    busy = true;
    try {
      const r = await fetch('/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title, when: 'admin', date: today }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not add it');
      title = '';
      toast(`Task added. Reminder: ${remindLabel(j.task, tz)}`);
      taskState.version++;
      refreshDue();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }
</script>

<section class="panel tp" id="tasks">
  <div class="sec-head">
    <h2>Today's tasks</h2>
    <span class="hright">
      {#if multi}
        <span class="seg" role="radiogroup" aria-label="Which tasks">
          <button role="radio" aria-checked={scope === 'offer'} class:on={scope === 'offer'} onclick={() => setScope('offer')}>This offer</button>
          <button role="radio" aria-checked={scope === 'all'} class:on={scope === 'all'} onclick={() => setScope('all')}>All offers</button>
        </span>
      {/if}
      {#if tasks}<span class="faint small">{openToday} for today</span>{/if}
    </span>
  </div>
  <form class="quick" onsubmit={add}>
    <input bind:value={title} placeholder="Add a task for your next admin time" aria-label="New task" />
    <button class="btn small" disabled={busy || !title.trim()}><Icon name="plus" size={14} />Add</button>
  </form>
  {#if tasks === null}
    <p class="faint small">Loading</p>
  {:else}
    {#if !todays.length}
      <p class="faint small">Nothing due today. Add tasks here or on a lead, and they remind you when it's time.</p>
    {/if}
    {#each [...todays, ...(showLater && later ? [later] : [])] as g (g.key)}
      <h3 class:due={g.key === 'due'}>{g.label}</h3>
      <ul>
        {#each g.items as t (t.id)}
          <li class:due={t.due}>
            {#if t.callback}
              <a class="tick cbk" href={t.leadId ? `/leads/${t.leadId}?offer=${t.offerId}` : `/reporting/closing?offer=${t.offerId}`} data-sveltekit-reload title="Open the lead to call and log what happened" aria-label="Open {t.lead}"><Icon name="phone" size={12} /></a>
            {:else}
              <button class="tick" onclick={() => markDone(t)} aria-label="Mark {t.title} done"></button>
            {/if}
            <span class="tx">
              <b>{t.title}</b>
              <span class="small faint">
                {#if t.callback}Callback{t.note ? `, ${t.note}` : ''}{' · '}{t.due ? (t.date < today ? `was due ${t.date.slice(8)}/${t.date.slice(5, 7)}` : 'today') : remindLabel(t, tz)}{:else}{#if t.leadId}<a href="/leads/{t.leadId}?offer={t.offerId}" data-sveltekit-reload>{t.lead || 'Lead'}</a>{' · '}{/if}{t.due ? 'Due now' : remindLabel(t, tz)}{/if}
              </span>
            </span>
          </li>
        {/each}
      </ul>
    {/each}
    {#if later}
      <button class="more" onclick={() => (showLater = !showLater)}>{showLater ? 'Hide' : 'Show'} {later.items.length} coming up</button>
    {/if}
  {/if}
</section>

<style>
  .tp {
    padding: 22px;
    display: grid;
    gap: 10px;
    align-content: start;
  }
  .sec-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  h2 {
    margin: 0;
  }
  .quick {
    display: flex;
    gap: 8px;
  }
  .quick input {
    flex: 1;
    min-width: 0;
    font: inherit;
    font-size: 14px;
    color: var(--ink);
    background: var(--raised);
    border: 1px solid var(--line);
    border-radius: var(--r-ctl, 10px);
    padding: 8px 11px;
  }
  h3 {
    margin: 6px 0 0;
    font-size: 12.5px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--ink-3);
  }
  h3.due {
    color: var(--yellow-ink);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  li {
    display: flex;
    align-items: start;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 10px;
    border: 1px solid var(--line-2);
    background: var(--raised);
  }
  li.due {
    border-color: color-mix(in srgb, var(--yellow) 60%, transparent);
    background: var(--yellow-soft);
  }
  .tick {
    flex: none;
    width: 20px;
    height: 20px;
    margin-top: 1px;
    border-radius: 6px;
    border: 2px solid var(--line);
    background: var(--raised);
    padding: 0;
  }
  .tick:hover {
    border-color: var(--green);
  }
  .sec-head {
    flex-wrap: wrap;
    gap: 8px;
  }
  .hright {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }
  .seg {
    display: inline-flex;
    padding: 2px;
    border-radius: 999px;
    background: var(--chalk);
    border: 1px solid var(--line-2);
  }
  .seg button {
    border: 0;
    background: none;
    padding: 3px 10px;
    border-radius: 999px;
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink-3);
  }
  .seg button.on {
    background: var(--raised);
    color: var(--ink);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
  }
  .more {
    justify-self: start;
    border: 0;
    background: none;
    padding: 0;
    font: inherit;
    font-size: 13px;
    color: var(--ink-2);
    text-decoration: underline;
  }
  .cbk {
    display: grid;
    place-items: center;
    border-color: color-mix(in srgb, var(--yellow) 70%, transparent);
    color: var(--yellow-ink);
  }
  .tx {
    flex: 1;
    display: grid;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  @media (max-width: 620px) {
    .tp {
      padding: 16px;
    }
  }
</style>
