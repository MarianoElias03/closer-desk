<script>
  // Tasks: everything you've set yourself to do, plus callbacks set for a day with no time. Tap one to
  // open its lead; tick it off or move it to another day.
  import { page } from '$app/state';
  import Icon from '$lib/components/Icon.svelte';
  import TaskRow from '$lib/components/TaskRow.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { taskState, refreshDue, markDone, remindLabel } from '$lib/tasks.svelte.js';
  import { dayKey, addDays } from '$lib/time.js';

  const tz = $derived(page.data.tz);
  const today = $derived(page.data.today);
  const offerId = $derived(page.data.offer?.id);
  const multi = $derived((page.data.offers || []).length > 1);
  const hasAdmin = $derived((page.data.blocks || []).some((b) => b.kind === 'admin'));

  let tasks = $state(null);
  let done = $state([]);
  let showDone = $state(false);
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

  async function load() {
    const [a, b] = await Promise.all([fetch('/api/tasks'), fetch('/api/tasks?done=1')]);
    tasks = a.ok ? (await a.json()).tasks : [];
    done = b.ok ? (await b.json()).tasks : [];
  }
  $effect(() => {
    void taskState.version;
    load();
  });

  const mine = (t) => !multi || scope === 'all' || t.offerId == null || t.offerId === offerId;
  const groups = $derived.by(() => {
    const list = (tasks || []).filter(mine);
    const d = (t) => dayKey(t.remindAt, tz);
    const tomorrow = addDays(today, 1);
    const week = addDays(today, 7);
    return [
      { key: 'due', label: 'Due now', items: list.filter((t) => t.due) },
      { key: 'today', label: 'Later today', items: list.filter((t) => !t.due && d(t) === today) },
      { key: 'tomorrow', label: 'Tomorrow', items: list.filter((t) => !t.due && d(t) === tomorrow) },
      { key: 'week', label: 'This week', items: list.filter((t) => !t.due && d(t) > tomorrow && d(t) <= week) },
      { key: 'later', label: 'Later', items: list.filter((t) => !t.due && d(t) > week) }
    ].filter((g) => g.items.length);
  });
  const doneShown = $derived(done.filter(mine));

  // a task of your own (not on a lead)
  let f = $state({ title: '', when: 'admin', date: '', time: '' });
  let busy = $state(false);
  async function add(e) {
    e.preventDefault();
    busy = true;
    try {
      const r = await fetch('/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...f, date: f.date || today }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not add it');
      toast(`Task added. Reminder: ${remindLabel(j.task, tz)}`);
      f = { title: '', when: f.when, date: '', time: '' };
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

<svelte:head><title>Tasks · Closer Desk</title></svelte:head>

<header class="top">
  <div>
    <h1>Tasks</h1>
    <p class="muted">What you've set yourself to do, and callbacks set for a day with no time. Tap one to open the lead.</p>
  </div>
  {#if multi}
    <span class="seg" role="radiogroup" aria-label="Which tasks">
      <button role="radio" aria-checked={scope === 'offer'} class:on={scope === 'offer'} onclick={() => setScope('offer')}>This offer</button>
      <button role="radio" aria-checked={scope === 'all'} class:on={scope === 'all'} onclick={() => setScope('all')}>All offers</button>
    </span>
  {/if}
</header>

<section class="panel addp">
  <form class="add" onsubmit={add}>
    <input class="ti" bind:value={f.title} placeholder="Add a task" aria-label="New task" required />
    <select bind:value={f.when} aria-label="Remind me">
      <option value="admin">In admin time</option>
      <option value="day">That morning</option>
      <option value="time">At a time</option>
    </select>
    <input type="date" bind:value={f.date} min={today} aria-label="Day" />
    {#if f.when === 'time'}<input type="time" bind:value={f.time} required aria-label="Time" />{/if}
    <button class="btn small primary" disabled={busy}><Icon name="plus" size={14} />Add</button>
  </form>
  {#if f.when === 'admin' && !hasAdmin}<p class="faint small">No admin blocks yet, so these remind you when your day starts. Add one in <a href="/settings#hours">Settings > Your day plan</a>.</p>{/if}
</section>

{#if tasks === null}
  <p class="faint">Loading</p>
{:else if !groups.length}
  <div class="empty panel">Nothing to do. Add tasks here or on a lead, and they remind you when it's time.</div>
{:else}
  {#each groups as g (g.key)}
    <section class="grp">
      <h2 class:due={g.key === 'due'}>{g.label} <span class="faint">{g.items.length}</span></h2>
      <ul>
        {#each g.items as t (t.id)}<TaskRow task={t} {tz} {today} ondeleted={t.callback ? null : remove} />{/each}
      </ul>
    </section>
  {/each}
{/if}

{#if doneShown.length}
  <button class="linkish" onclick={() => (showDone = !showDone)}>{showDone ? 'Hide' : 'Show'} {doneShown.length} done in the last two weeks</button>
  {#if showDone}
    <ul class="donel">
      {#each doneShown as t (t.id)}
        <li>
          <button class="tick" onclick={() => markDone(t, false)} aria-label="Mark {t.title} not done"><Icon name="check" size={12} /></button>
          <s>{t.title}</s>{#if t.lead}<span class="faint small">{t.lead}</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
{/if}

<style>
  .top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: end;
    gap: 12px;
    margin-bottom: 18px;
  }
  h1 {
    margin: 0;
  }
  .top p {
    margin: 6px 0 0;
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
    padding: 4px 12px;
    border-radius: 999px;
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-3);
  }
  .seg button.on {
    background: var(--raised);
    color: var(--ink);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
  }
  .addp {
    padding: 14px;
    margin-bottom: 18px;
    display: grid;
    gap: 8px;
  }
  .add {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .add input,
  .add select {
    font: inherit;
    font-size: 14px;
    color: var(--ink);
    background: var(--raised);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 7px 10px;
    min-width: 0;
  }
  .ti {
    flex: 1 1 240px;
  }
  .grp {
    margin-bottom: 18px;
  }
  .grp h2 {
    margin: 0 0 8px;
    font-size: 13px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--ink-3);
  }
  .grp h2.due {
    color: var(--yellow-ink);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  .empty {
    padding: 26px;
    text-align: center;
    color: var(--ink-2);
  }
  .linkish {
    border: 0;
    background: none;
    padding: 0;
    font: inherit;
    font-size: 13px;
    color: var(--ink-2);
    text-decoration: underline;
    margin-bottom: 8px;
  }
  .donel li {
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 6px 10px;
    opacity: 0.75;
  }
  .tick {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    border: 2px solid var(--green);
    background: var(--green);
    color: #fff;
    display: grid;
    place-items: center;
    padding: 0;
  }
</style>
