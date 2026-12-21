<script>
  // Tasks on a lead: things to do for them, each with a reminder (in your next admin time, on a day, or
  // at a time). Reminders show on the page and as a notification on your browsers and phones.
  import { page } from '$app/state';
  import Icon from './Icon.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { taskState, markDone, refreshDue, remindLabel } from '$lib/tasks.svelte.js';

  let { lead } = $props();
  let tasks = $state([]);
  let adding = $state(false);
  let busy = $state(false);
  let f = $state(null);
  let showDone = $state(false);
  const tz = $derived(page.data.tz);
  const today = $derived(page.data.today);
  const hasAdmin = $derived((page.data.blocks || []).some((b) => b.kind === 'admin'));

  async function load() {
    const r = await fetch(`/api/tasks?lead=${lead.id}`);
    if (r.ok) tasks = (await r.json()).tasks;
  }
  $effect(() => {
    void taskState.version;
    void lead.id;
    load();
  });
  const open = $derived(tasks.filter((t) => !t.done));
  const done = $derived(tasks.filter((t) => t.done));

  function start() {
    f = { title: '', note: '', when: 'admin', date: today, time: '' };
    adding = true;
  }
  async function save(e) {
    e.preventDefault();
    busy = true;
    try {
      const r = await fetch('/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...f, leadId: lead.id }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not add it');
      toast(`Task added. Reminder: ${remindLabel(j.task, tz)}`);
      adding = false;
      taskState.version++;
      refreshDue();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }
  async function remove(t) {
    const r = await fetch(`/api/tasks?id=${t.id}`, { method: 'DELETE' });
    if (!r.ok) return toast('Could not delete it', 'error');
    taskState.version++;
    refreshDue();
  }
</script>

<section class="panel tasks">
  <div class="thead">
    <h2><Icon name="check" size={18} />Tasks</h2>
    {#if !adding}<button class="btn small" onclick={start}><Icon name="plus" size={14} />Add a task</button>{/if}
  </div>

  {#if adding}
    <form class="tform" onsubmit={save}>
      <label class="field">To do<input bind:value={f.title} placeholder="Send the assessment email" required /></label>
      <label class="field">Note <span class="faint">(optional)</span><input bind:value={f.note} placeholder="Attach the brief from the call" /></label>
      <div class="when" role="radiogroup" aria-label="Remind me">
        <span class="k">Remind me</span>
        <label><input type="radio" bind:group={f.when} value="admin" />In admin time</label>
        <label><input type="radio" bind:group={f.when} value="time" />At a time</label>
        <label><input type="radio" bind:group={f.when} value="day" />That morning</label>
      </div>
      <div class="dt">
        <label class="field">{f.when === 'admin' ? 'From' : 'On'}<input type="date" bind:value={f.date} min={today} required /></label>
        {#if f.when === 'time'}<label class="field">At<input type="time" bind:value={f.time} required /></label>{/if}
      </div>
      {#if f.when === 'admin' && !hasAdmin}
        <p class="faint small">You have no admin blocks yet, so it reminds you when your day starts. Add one in <a href="/settings#hours">Settings > Your day plan</a>.</p>
      {/if}
      <div class="acts">
        <button type="button" class="btn small ghost" onclick={() => (adding = false)}>Cancel</button>
        <button class="btn small primary" disabled={busy}>{busy ? 'Adding…' : 'Add task'}</button>
      </div>
    </form>
  {/if}

  {#if open.length}
    <ul class="list">
      {#each open as t (t.id)}
        <li class:due={t.due}>
          <button class="tick" onclick={() => markDone(t)} aria-label="Mark {t.title} done"></button>
          <span class="tx">
            <b>{t.title}</b>
            {#if t.note}<span class="muted small">{t.note}</span>{/if}
            <span class="small {t.due ? 'duetxt' : 'faint'}"><Icon name="clock" size={12} />{t.due ? 'Due now' : remindLabel(t, tz)}</span>
          </span>
          <button class="btn small ghost" onclick={() => remove(t)} aria-label="Delete {t.title}"><Icon name="trash" size={14} /></button>
        </li>
      {/each}
    </ul>
  {:else if !adding}
    <p class="faint small">Nothing to do for {lead.contact || lead.business || 'this lead'} right now.</p>
  {/if}

  {#if done.length}
    <button class="linkish small" onclick={() => (showDone = !showDone)}>{showDone ? 'Hide' : 'Show'} {done.length} done</button>
    {#if showDone}
      <ul class="list donelist">
        {#each done as t (t.id)}
          <li>
            <button class="tick on" onclick={() => markDone(t, false)} aria-label="Mark {t.title} not done"><Icon name="check" size={12} /></button>
            <span class="tx"><s>{t.title}</s></span>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>

<style>
  .tasks {
    padding: 22px;
    display: grid;
    gap: 12px;
  }
  .thead {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
  }
  h2 {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .tform {
    display: grid;
    gap: 10px;
    padding: 14px;
    border-radius: 12px;
    border: 1px solid var(--line);
  }
  .when {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    align-items: center;
    font-size: 14px;
  }
  .when label {
    display: inline-flex;
    gap: 6px;
    align-items: center;
  }
  .k {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }
  .dt {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 200px));
    gap: 10px;
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  .list li {
    display: flex;
    align-items: start;
    gap: 10px;
    padding: 8px 6px 8px 10px;
    border-radius: 10px;
    border: 1px solid var(--line-2);
    background: var(--raised);
  }
  .list li.due {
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
    display: grid;
    place-items: center;
    padding: 0;
    color: var(--raised);
  }
  .tick:hover {
    border-color: var(--green);
  }
  .tick.on {
    background: var(--green);
    border-color: var(--green);
  }
  .tx {
    flex: 1;
    display: grid;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .tx span {
    display: inline-flex;
    gap: 4px;
    align-items: center;
  }
  .duetxt {
    color: var(--yellow-ink);
    font-weight: 600;
  }
  .donelist li {
    opacity: 0.7;
  }
  .linkish {
    justify-self: start;
    border: 0;
    background: none;
    padding: 0;
    color: var(--ink-2);
    text-decoration: underline;
    font: inherit;
    font-size: 13px;
  }
  @media (max-width: 620px) {
    .tasks {
      padding: 16px;
    }
  }
</style>
