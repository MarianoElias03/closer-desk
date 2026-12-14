<script>
  import { invalidateAll } from '$app/navigation';
  import MonthSwitch from '$lib/components/MonthSwitch.svelte';
  import CallDrawer from '$lib/components/CallDrawer.svelte';
  import FormAnswers from '$lib/components/FormAnswers.svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { CALL_OUTCOMES } from '$lib/stats.js';
  import { pct, money, time, dayLabel } from '$lib/fmt.js';
  import { dayKey } from '$lib/time.js';
  import { toast } from '$lib/toast.svelte.js';

  let { data } = $props();
  const tz = $derived(data.tz);

  const SOURCES = [
    { key: 'me', label: 'You booked (SDR)', short: 'You booked', tone: 'blue', hint: 'Calls you set yourself, from dialling or booking them in' },
    { key: 'direct', label: 'Booked in directly', short: 'Booked directly', tone: 'yellow', hint: "They booked in with you without you qualifying them first" }
  ];

  function stats(list) {
    const logged = list.filter((c) => c.outcome !== 'pending');
    const noShow = logged.filter((c) => c.outcome === 'no_show').length;
    const showed = logged.length - noShow;
    const closed = logged.filter((c) => c.outcome === 'closed').length;
    return {
      n: list.length,
      upcoming: list.length - logged.length,
      logged: logged.length,
      showed,
      showRate: logged.length ? showed / logged.length : null,
      closed,
      closeRate: showed ? closed / showed : null,
      unqualified: logged.filter((c) => c.outcome === 'unqualified').length,
      cash: list.reduce((s, c) => s + (Number(c.cash) || 0), 0),
      forms: list.filter((c) => c.form).length
    };
  }
  const by = $derived({ me: data.calls.filter((c) => c.bookedBy === 'me'), direct: data.calls.filter((c) => c.bookedBy === 'direct') });
  const st = $derived({ me: stats(by.me), direct: stats(by.direct) });
  const guessed = $derived(data.calls.filter((c) => c.bookedByGuess));
  const total = $derived(data.calls.length);

  const ROWS = [
    ['Calls booked', (s) => s.n],
    ['Filled in the pre-call form', (s) => s.forms],
    ['Still to happen or not logged', (s) => s.upcoming],
    ['Showed up', (s) => s.showed],
    ['Show rate', (s) => pct(s.showRate, 0)],
    ['Unqualified', (s) => s.unqualified],
    ['Closed', (s) => s.closed],
    ['Close rate on calls that showed', (s) => pct(s.closeRate, 0)],
    ['Cash collected', (s) => money(s.cash)]
  ];

  let view = $state('direct');
  const shown = $derived(view === 'guessed' ? guessed : by[view]);
  let openId = $state(null);
  // a form notification links here with ?call=: open it, then drop it from the address
  $effect(() => {
    if (!data.openCall) return;
    openId = data.openCall;
    const u = new URL(page.url);
    u.searchParams.delete('call');
    u.searchParams.set('m', data.month);
    goto(u, { replaceState: true, noScroll: true, keepFocus: true });
  });
  const toReview = $derived(data.inbox.filter((a) => a.call && a.status === 'new'));
  const unmatched = $derived(data.inbox.filter((a) => !a.call));
  const FORM_TAGS = { not: ['Not qualified', 'red'], check: ['Check on call', 'yellow'], ok: ['Qualified', 'green'] };
  const withForm = $derived({ me: by.me.filter((c) => c.form).length, direct: by.direct.filter((c) => c.form).length });
  async function attach(a, callId) {
    if (!callId) return;
    const r = await fetch(`/api/form-answers/${encodeURIComponent(a.id)}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ callId }) });
    if (!r.ok) return toast('Could not attach it', 'error');
    toast('Attached to the call');
    await invalidateAll();
  }
  const when = (iso) => `${dayLabel(dayKey(iso, tz), { weekday: 'short', day: 'numeric', month: 'short' })}, ${time(iso, tz)}`;
  const openCall = $derived(data.calls.find((c) => c.id === openId));

  // what they wrote on the booking form, before the contact details the calendar adds
  const formNote = (c) => (c.description || '').split(/={5,}/)[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const outcomeOf = (c) => CALL_OUTCOMES.find((o) => o.key === c.outcome) || CALL_OUTCOMES[0];

  let busy = $state(null);
  async function mark(c, k) {
    busy = c.id;
    try {
      const r = await fetch(`/api/calls/${encodeURIComponent(c.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bookedBy: k })
      });
      if (!r.ok) throw new Error();
      toast(`${c.prospect}: ${k === 'me' ? 'booked by you' : 'booked in directly'}`);
      await invalidateAll();
    } catch {
      toast('Could not save. Try again.', 'error');
    } finally {
      busy = null;
    }
  }
  const mine = $derived(st.me.n);
</script>

<svelte:head><title>Bookings · Closer Desk</title></svelte:head>

<header class="top">
  <div>
    <h1>Bookings</h1>
    <p class="muted">Where this month's closing calls came from: the ones you set yourself, and the ones that booked in with you directly without you qualifying them.</p>
  </div>
  <MonthSwitch month={data.month} base="/bookings" />
</header>

{#if toReview.length || unmatched.length}
  <section class="panel" id="forms">
    <div class="head">
      <h2>Pre-call forms to look at</h2>
      <p class="faint">New answers in, and any that couldn't be matched to a call.</p>
    </div>
    {#if toReview.length}
      <ul class="inbox">
        {#each toReview as a (a.id)}
          <li>
            <div class="ih">
              <strong>{a.call.prospect}</strong>
              <span class="faint small">Call {when(a.call.start)}</span>
              <a class="btn small" href="/bookings?call={encodeURIComponent(a.call.id)}">Open call</a>
            </div>
            <FormAnswers form={a} open={false} />
          </li>
        {/each}
      </ul>
    {/if}
    {#if unmatched.length}
      <h3 class="sub">Not matched to a call</h3>
      <ul class="inbox">
        {#each unmatched as a (a.id)}
          <li>
            <div class="ih">
              <strong>{a.name || a.email || a.phone || 'No name given'}</strong>
              <span class="faint small">{[a.email, a.phone].filter(Boolean).join(' · ')}</span>
              <select onchange={(e) => attach(a, e.currentTarget.value)} aria-label="Attach to a call">
                <option value="">Attach to a call…</option>
                {#each data.pickCalls as c}<option value={c.id}>{c.prospect} · {when(c.start)}</option>{/each}
              </select>
            </div>
            <FormAnswers form={a} open={false} />
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

<section class="panel split">
  <div class="cards">
    {#each SOURCES as s}
      <div class="card t-{s.tone}">
        <span class="lbl"><i></i>{s.label}</span>
        <strong class="num big">{st[s.key].n}</strong>
        <span class="faint small">{total ? pct(st[s.key].n / total, 0) : '0%'} of {total} call{total === 1 ? '' : 's'} · {s.hint}</span>
        {#if st[s.key].n}<span class="faint small">{withForm[s.key]} of {st[s.key].n} filled in the pre-call form</span>{/if}
      </div>
    {/each}
  </div>
  {#if total}
    <div class="bar" aria-hidden="true">
      <span class="t-blue" style:flex={st.me.n}></span>
      <span class="t-yellow" style:flex={st.direct.n}></span>
    </div>
  {/if}
  {#if data.sdrBooked != null}
    <p class="faint small note">
      Your Dialling tab has {data.sdrBooked} booking{data.sdrBooked === 1 ? '' : 's'} logged this month and {mine} call{mine === 1 ? ' is' : 's are'} marked as yours here.
      {#if data.sdrBooked !== mine}They can differ because a booking counts on the day you made it and a call on the day it happens. If one of yours is marked as direct, switch it below.{/if}
    </p>
  {/if}
  {#if guessed.length}
    <p class="small note guess">
      {guessed.length} call{guessed.length === 1 ? ' is' : 's are'} guessed: calls matched to a lead you booked count as yours, everything else as direct.
      <button class="linkish" onclick={() => (view = 'guessed')}>Check them</button>
    </p>
  {/if}
</section>

<section class="panel">
  <div class="head">
    <h2>How they do</h2>
    <p class="faint">Compare the calls you set with the ones that booked in directly.</p>
  </div>
  <div class="tablewrap">
    <table>
      <thead>
        <tr><th></th>{#each SOURCES as s}<th class="t-{s.tone}"><i></i>{s.short}</th>{/each}</tr>
      </thead>
      <tbody>
        {#each ROWS as [label, f]}
          <tr><td>{label}</td>{#each SOURCES as s}<td class="num">{f(st[s.key])}</td>{/each}</tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<section class="panel" id="list">
  <div class="head row">
    <h2>The calls</h2>
    <div class="tabs" role="tablist">
      <button role="tab" class:on={view === 'direct'} aria-selected={view === 'direct'} onclick={() => (view = 'direct')}>Booked directly <span class="n">{st.direct.n}</span></button>
      <button role="tab" class:on={view === 'me'} aria-selected={view === 'me'} onclick={() => (view = 'me')}>You booked <span class="n">{st.me.n}</span></button>
      <button role="tab" class:on={view === 'guessed'} aria-selected={view === 'guessed'} onclick={() => (view = 'guessed')}>Guessed <span class="n">{guessed.length}</span></button>
    </div>
  </div>
  {#if !shown.length}
    <p class="faint empty">{view === 'guessed' ? 'Every call this month has who booked it set.' : 'No calls here this month.'}</p>
  {:else}
    <ul class="list">
      {#each shown as c (c.id)}
        {@const o = outcomeOf(c)}
        {@const note = formNote(c)}
        <li class="item t-{o.tone}">
          <button class="main" onclick={() => (openId = c.id)}>
            <span class="when faint small">{dayLabel(dayKey(c.start, tz), { weekday: 'short', day: 'numeric', month: 'short' })}, {time(c.start, tz)}</span>
            <strong>{c.prospect}</strong>
            {#if note}<span class="formnote small">“{note.length > 160 ? note.slice(0, 157) + '…' : note}”</span>{/if}
            <span class="badges">
              <span class="chip small"><span class="dot"></span>{o.label}{#if c.subOutcome} · {c.subOutcome}{/if}</span>
              {#if c.form}{@const ft = FORM_TAGS[c.form.tag]}<span class="chip small t-{ft?.[1] || 'blue'}" title={c.form.tagWhy || ''}><span class="dot"></span>Form: {ft ? ft[0] : 'in'}{#if c.form.tagWhy} · {c.form.tagWhy}{/if}</span>
              {:else if page.data.preForm && c.bookedBy === 'direct'}<span class="chip small faint">No form yet</span>{/if}
            </span>
          </button>
          <div class="who">
            <div class="seg" role="group" aria-label="Who booked {c.prospect}">
              <button class:on={c.bookedBy === 'me'} disabled={busy === c.id} onclick={() => mark(c, 'me')}>Me</button>
              <button class:on={c.bookedBy === 'direct'} disabled={busy === c.id} onclick={() => mark(c, 'direct')}>Direct</button>
            </div>
            {#if c.bookedByGuess}<span class="faint tiny">guessed</span>{/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

{#if openCall}
  <CallDrawer call={openCall} {tz} recordings={data.recordings} onclose={() => (openId = null)} />
{/if}

<style>
  .top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: end;
    gap: 16px;
    margin-bottom: 22px;
  }
  .top p {
    margin: 8px 0 0;
    max-width: 62ch;
  }
  .panel {
    padding: 22px;
    margin-bottom: 18px;
  }
  .split {
    display: grid;
    gap: 14px;
  }
  .cards {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  .card {
    display: grid;
    gap: 4px;
    padding: 16px;
    border-radius: 14px;
    background: color-mix(in srgb, var(--tone) 7%, var(--raised, #fff));
    border: 1px solid color-mix(in srgb, var(--tone) 30%, var(--line-2));
  }
  .lbl {
    display: inline-flex;
    gap: 8px;
    align-items: center;
    font-weight: 700;
    font-size: 13.5px;
  }
  i {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 3px;
    background: var(--tone);
  }
  .big {
    font-size: 40px;
    line-height: 1.1;
    font-weight: 750;
  }
  .bar {
    display: flex;
    height: 10px;
    gap: 3px;
    border-radius: 99px;
    overflow: hidden;
  }
  .bar span {
    background: var(--tone);
  }
  .note {
    margin: 0;
  }
  .guess {
    color: var(--ink-2, var(--ink));
  }
  .linkish {
    border: 0;
    background: none;
    padding: 0;
    color: var(--blue);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .head {
    margin-bottom: 14px;
  }
  .head h2 {
    margin: 0;
  }
  .head p {
    margin: 4px 0 0;
  }
  .head.row {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
  }
  .tablewrap {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }
  th,
  td {
    padding: 9px 10px;
    border-bottom: 1px solid var(--line-2);
    text-align: right;
  }
  th:first-child,
  td:first-child {
    text-align: left;
  }
  th {
    font-size: 12.5px;
    white-space: nowrap;
  }
  th i {
    margin-right: 6px;
  }
  td.num {
    font-weight: 700;
  }
  .tabs,
  .seg {
    display: inline-flex;
    padding: 3px;
    gap: 3px;
    border-radius: 12px;
    border: 1px solid var(--line);
    background: var(--raised, #fff);
  }
  .tabs button,
  .seg button {
    height: 30px;
    padding: 0 11px;
    border: 0;
    border-radius: 9px;
    background: none;
    color: var(--ink-2, var(--ink));
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }
  .tabs button.on,
  .seg button.on {
    background: var(--ink);
    color: var(--chalk, #fff);
  }
  .n {
    opacity: 0.65;
    margin-left: 3px;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .item {
    position: relative;
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 10px 12px 10px 16px;
    border-radius: 12px;
    background: var(--raised);
    border: 1px solid var(--line-2);
  }
  .item::before {
    content: '';
    position: absolute;
    left: 0;
    top: 10px;
    bottom: 10px;
    width: 4px;
    border-radius: 0 4px 4px 0;
    background: var(--tone, var(--line));
  }
  .main {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 3px;
    justify-items: start;
    border: 0;
    background: none;
    padding: 0;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .main strong {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .main:hover strong {
    color: var(--blue);
  }
  .formnote {
    color: var(--ink-2, var(--ink));
    font-style: italic;
  }
  .chip {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    font-weight: 600;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--tone, var(--line));
  }
  .who {
    display: grid;
    gap: 2px;
    justify-items: center;
    flex: none;
  }
  .small {
    font-size: 12.5px;
  }
  .tiny {
    font-size: 11px;
  }
  .empty {
    margin: 0;
  }
  @media (max-width: 640px) {
    .cards {
      grid-template-columns: 1fr;
    }
    .panel {
      padding: 16px;
    }
    .item {
      flex-wrap: wrap;
    }
    .tabs {
      width: 100%;
    }
    .tabs button {
      flex: 1;
      padding: 0 6px;
      font-size: 12.5px;
    }
  }
  .inbox {
    list-style: none;
    margin: 0 0 8px;
    padding: 0;
    display: grid;
    gap: 10px;
  }
  .inbox li {
    display: grid;
    gap: 8px;
  }
  .ih {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 12px;
    align-items: center;
  }
  .ih select {
    height: 32px;
    border-radius: 8px;
    border: 1px solid var(--line);
    padding: 0 8px;
    font: inherit;
    font-size: 13px;
    max-width: 100%;
    background: var(--raised, #fff);
  }
  h3.sub {
    margin: 16px 0 10px;
    font-size: 15px;
  }
  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
  }
</style>
