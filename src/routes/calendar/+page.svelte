<script>
  import { fade, scale } from 'svelte/transition';
  import Icon from '$lib/components/Icon.svelte';
  import CallDrawer from '$lib/components/CallDrawer.svelte';
  import CallRow from '$lib/components/CallRow.svelte';
  import { CALL_OUTCOMES } from '$lib/stats.js';
  import { dayLabel, time } from '$lib/fmt.js';
  import { addDays, dayKey, tzOffset, dayStartIso } from '$lib/time.js';
  import { invalidateAll, goto } from '$app/navigation';
  import { toast } from '$lib/toast.svelte.js';

  let { data } = $props();
  // data.all: the All offers calendar. Every offer's bookings, coloured by offer; nothing is dragged
  // here, and a booking opens in its own offer (where it's changed).
  const base = $derived(data.all ? '/overall/calendar' : '/calendar');
  const OFFER_TONES = ['blue', 'green', 'yellow', 'red', 'slate', 'iron'];
  const offerTone = (id) => OFFER_TONES[(Math.abs(Number(id)) + OFFER_TONES.length - 1) % OFFER_TONES.length];
  const offerName = (id) => data.allOffers?.find((o) => o.id === id)?.name || 'Offer';
  async function openInOffer(c) {
    const res = await fetch(`/api/offers/${c.offerId}/open`, { method: 'POST' });
    if (!res.ok) return toast('Could not switch offer', 'error');
    await goto(`/calendar?w=${data.week}`, { invalidateAll: true });
    toast(`Now on ${offerName(c.offerId)}`);
  }
  const tz = $derived(data.tz);
  const days = $derived(Array.from({ length: 7 }, (_, i) => addDays(data.week, i)));

  const minutesOf = (iso) => {
    const d = new Date(iso);
    const local = new Date(d.getTime() + tzOffset(d, tz) * 60000);
    return local.getUTCHours() * 60 + local.getUTCMinutes();
  };

  const byDay = $derived.by(() => {
    const m = Object.fromEntries(days.map((d) => [d, []]));
    const laneOf = {};
    const lanesOf = {};
    for (const c of data.calls) m[dayKey(c.start, tz)]?.push(c);
    // side-by-side lanes for overlapping calls
    for (const list of Object.values(m)) {
      const lanes = [];
      for (const c of list) {
        const s = minutesOf(c.start);
        let lane = lanes.findIndex((end) => end <= s);
        if (lane < 0) lane = lanes.push(0) - 1;
        lanes[lane] = s + Math.max(30, (new Date(c.end) - new Date(c.start)) / 60000);
        laneOf[c.id] = lane;
      }
      for (const c of list) lanesOf[c.id] = lanes.length;
    }
    return { m, laneOf, lanesOf };
  });

  // everything else on your calendars this week: this offer's other events by name, other offers'
  // calendars only as busy time (change those from that offer)
  let busy = $state({ events: [], calendar: '', unread: [] });
  $effect(() => {
    const start = dayStartIso(data.week, tz);
    const end = dayStartIso(addDays(data.week, 7), tz);
    void data.calls.length;
    let stale = false;
    fetch(`/api/calendar/busy?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}${data.all ? '&all=1' : ''}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => !stale && j && (busy = j))
      .catch(() => {});
    return () => (stale = true);
  });
  const busyByDay = $derived.by(() => {
    const m = Object.fromEntries(days.map((d) => [d, []]));
    for (const e of busy.events) m[dayKey(e.start, tz)]?.push(e);
    return m;
  });

  const range = $derived.by(() => {
    let lo = 8 * 60,
      hi = 20 * 60;
    for (const c of [...data.calls, ...busy.events]) {
      lo = Math.min(lo, Math.floor(minutesOf(c.start) / 60) * 60);
      hi = Math.max(hi, Math.ceil((minutesOf(c.start) + 60) / 60) * 60);
    }
    return { lo, hi: Math.min(hi, 24 * 60) };
  });
  const hours = $derived(Array.from({ length: (range.hi - range.lo) / 60 }, (_, i) => range.lo / 60 + i));
  const PX = 1.5; // px per minute

  const tone = (c) => CALL_OUTCOMES.find((o) => o.key === c.outcome)?.tone || 'none';
  const nowMin = $derived(minutesOf(new Date().toISOString()));

  // ---- drag a booking to a new time or day ----
  let drag = $state(null); // { id, grab, day, min, moved, x0, y0 }
  let pending = $state(null); // { call, day, min }
  let notify = $state(false);
  let moving = $state(false);
  let justDragged = false;
  const SNAP = 15;
  const canMove = (c) => !data.all && new Date(c.end) > new Date() && c.status !== 'cancelled';
  function down(e, c) {
    if (!canMove(c) || e.button !== 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    drag = { id: c.id, grab: e.clientY - r.top, day: dayKey(c.start, tz), min: minutesOf(c.start), moved: false, x0: e.clientX, y0: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
    drag.moved = true;
    const col = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.dataset?.day);
    if (!col) return;
    const top = col.getBoundingClientRect().top;
    const m = range.lo + (e.clientY - top - drag.grab) / PX;
    drag.day = col.dataset.day;
    drag.min = Math.max(0, Math.min(24 * 60 - SNAP, Math.round(m / SNAP) * SNAP));
  }
  function up(c) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.moved) return;
    justDragged = true;
    setTimeout(() => (justDragged = false), 50);
    if (d.day === dayKey(c.start, tz) && d.min === minutesOf(c.start)) return;
    notify = false;
    pending = { call: c, day: d.day, min: d.min };
  }
  const isoAt = (day, min) => new Date(Date.parse(dayStartIso(day, tz)) + min * 60000).toISOString();
  const hhmm = (min) => {
    const h = Math.floor(min / 60), m = min % 60;
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  };
  async function confirmMove() {
    const { call, day, min } = pending;
    moving = true;
    try {
      const start = isoAt(day, min);
      const end = new Date(Date.parse(start) + (Date.parse(call.end) - Date.parse(call.start))).toISOString();
      const r = await fetch(`/api/calls/${encodeURIComponent(call.id)}/booking`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ start, end, notify }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.message || 'Could not move it');
      toast(`${call.prospect} moved to ${dayLabel(day, { weekday: 'short', day: 'numeric', month: 'short' })}, ${hhmm(min)}${j.notified ? '. Guests emailed.' : ''}`);
      pending = null;
      await invalidateAll();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      moving = false;
    }
  }

  let openId = $state(null);
  const openCall = $derived(openId ? data.calls.find((c) => c.id === openId) : null);
  const weekLabel = $derived(`${dayLabel(days[0], { day: 'numeric', month: 'short' })} to ${dayLabel(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}`);
</script>

<svelte:head><title>Calendar · Closer Desk</title></svelte:head>

<header class="top">
  <div>
    <h1>Calendar</h1>
    <p class="muted">{data.calls.length} sales {data.calls.length === 1 ? 'call' : 'calls'}, {weekLabel}{#if data.all}<span class="faint">, every offer. Click a booking to open it in its offer, where you can move or change it.</span>{:else if busy.calendar}<span class="faint">. {data.offer.name}'s calendar{busy.account ? ` (${busy.account})` : ' (personal)'}; other calendars show as busy</span>{/if}</p>
    {#if busy.unread.length}<p class="faint small">Couldn't read {busy.unread.join(', ')} this time.</p>{/if}
  </div>
  <div class="nav">
    <a class="btn small" href="{base}?w={addDays(data.week, -7)}" aria-label="Previous week" data-sveltekit-noscroll><Icon name="left" size={16} /></a>
    <a class="btn small" href={base} data-sveltekit-noscroll>This week</a>
    <a class="btn small" href="{base}?w={addDays(data.week, 7)}" aria-label="Next week" data-sveltekit-noscroll><Icon name="right" size={16} /></a>
  </div>
</header>

<div class="legend">
  {#if data.all}
    {#each data.allOffers as o (o.id)}<span class="t-{offerTone(o.id)}"><i></i>{o.name}</span>{/each}
  {:else}
    {#each CALL_OUTCOMES as o}<span class="t-{o.tone}"><i></i>{o.label}</span>{/each}
  {/if}
</div>

{#key data.week}
  <div class="panel week" in:fade={{ duration: 220 }}>
    <div class="heads">
      <span></span>
      {#each days as d}
        <span class="dh" class:today={d === data.today}>
          <small>{dayLabel(d, { weekday: 'short' })}</small>
          <b class="num">{Number(d.slice(8))}</b>
        </span>
      {/each}
    </div>
    <div class="body" style:height="{(range.hi - range.lo) * PX}px">
      <div class="gutter">
        {#each hours as h}
          <span style:top="{(h * 60 - range.lo) * PX}px">{h === 12 ? '12pm' : h > 12 ? `${h - 12}pm` : `${h}am`}</span>
        {/each}
      </div>
      {#each days as d, di}
        <div class="daycol" class:today={d === data.today} data-day={d}>
          {#each hours as h}<span class="hl" style:top="{(h * 60 - range.lo) * PX}px"></span>{/each}
          {#if d === data.today && nowMin >= range.lo && nowMin <= range.hi}
            <span class="now" style:top="{(nowMin - range.lo) * PX}px"></span>
          {/if}
          {#each busyByDay[d] as e (e.id)}
            {@const btop = (minutesOf(e.start) - range.lo) * PX}
            {@const bh = Math.max(18, ((new Date(e.end) - new Date(e.start)) / 60000) * PX - 2)}
            <div class="busy" class:own={e.own} style:top="{btop}px" style:height="{bh}px" title="{e.own ? e.title : `Busy on ${e.from}`}, {time(e.start, tz)} to {time(e.end, tz)}">
              <span>{e.own ? e.title : `Busy · ${e.from}`}</span>
            </div>
          {/each}
          {#each byDay.m[d] as c, i (c.id)}
            {@const dragging = drag?.id === c.id && drag.moved}
            {@const top = ((dragging && drag.day === d ? drag.min : minutesOf(c.start)) - range.lo) * PX}
            {@const h = Math.max(26, ((new Date(c.end) - new Date(c.start)) / 60000) * PX - 2)}
            <button
              class="ev t-{data.all ? offerTone(c.offerId) : tone(c)}"
              class:pending={!data.all && c.outcome === 'pending'}
              class:movable={canMove(c)}
              class:dragging
              class:elsewhere={dragging && drag.day !== d}
              class:short={h < 46}
              style:top="{top}px"
              style:height="{h}px"
              style:left="calc({(byDay.laneOf[c.id] / byDay.lanesOf[c.id]) * 100}% + 2px)"
              style:width="calc({100 / byDay.lanesOf[c.id]}% - 4px)"
              onclick={() => !justDragged && (data.all ? openInOffer(c) : (openId = c.id))}
              title={data.all ? `${offerName(c.offerId)}: open it there to change it` : undefined}
              onpointerdown={(e) => down(e, c)}
              onpointermove={move}
              onpointerup={() => up(c)}
              onpointercancel={() => (drag = null)}
              in:scale={{ start: 0.85, duration: 260, delay: di * 30 + i * 20 }}
            >
              <b>{c.prospect}</b>
              <span class="num">{time(c.start, tz)}{#if data.all} · {offerName(c.offerId)}{/if}</span>
              {#if c.fathom}<span class="r" title="Recording linked"><Icon name="record" size={12} /></span>{/if}
            </button>
          {/each}
        </div>
      {/each}
    </div>
  </div>
{/key}

{#if drag?.moved}
  <div class="dragtip">{dayLabel(drag.day, { weekday: 'short', day: 'numeric', month: 'short' })}, {hhmm(drag.min)}</div>
{/if}

{#if pending}
  <div class="scrim" role="presentation" onclick={() => !moving && (pending = null)}></div>
  <div class="confirm panel" role="dialog" aria-modal="true" aria-label="Move this booking">
    <h3>Move {pending.call.prospect}?</h3>
    <p class="muted">To {dayLabel(pending.day, { weekday: 'long', day: 'numeric', month: 'long' })}, {hhmm(pending.min)}. Your Google Calendar changes too.</p>
    {#if pending.call.guests?.length}
      <label class="nt"><input type="checkbox" bind:checked={notify} />Email {pending.call.guests.length === 1 ? pending.call.guests[0] : `the ${pending.call.guests.length} guests`} the new time</label>
    {:else}
      <p class="faint small">No guests on this booking, so nobody gets emailed.</p>
    {/if}
    <div class="acts">
      <button class="btn small ghost" onclick={() => (pending = null)} disabled={moving}>Cancel</button>
      <button class="btn small primary" onclick={confirmMove} disabled={moving}>{moving ? 'Moving' : 'Move it'}</button>
    </div>
  </div>
{/if}

<div class="agenda">
  {#each days as d}
    {#if byDay.m[d].length}
      <h3 class:today={d === data.today}>{dayLabel(d, { weekday: 'long', day: 'numeric', month: 'short' })}</h3>
      <div class="alist">
        {#each byDay.m[d] as c (c.id)}<CallRow call={c} {tz} onopen={(x) => (data.all ? openInOffer(x) : (openId = x.id))} />{/each}
      </div>
    {/if}
  {/each}
</div>

{#if openCall && !data.all}
  <CallDrawer call={openCall} {tz} recordings={data.recordings} onclose={() => (openId = null)} />
{/if}

<style>
  .ev.movable {
    cursor: grab;
    touch-action: none;
  }
  .ev.dragging {
    cursor: grabbing;
    z-index: 5;
    box-shadow: 0 8px 24px rgba(20, 30, 50, 0.25);
    opacity: 0.92;
  }
  .ev.elsewhere {
    opacity: 0.25;
  }
  .dragtip {
    position: fixed;
    left: 50%;
    bottom: 24px;
    transform: translateX(-50%);
    z-index: 40;
    background: var(--ink);
    color: #fff;
    padding: 8px 14px;
    border-radius: 999px;
    font-weight: 700;
    font-size: 14px;
    pointer-events: none;
  }
  .scrim {
    position: fixed;
    inset: 0;
    background: rgba(20, 30, 50, 0.35);
    z-index: 50;
  }
  .confirm {
    position: fixed;
    z-index: 51;
    left: 50%;
    top: 30%;
    transform: translateX(-50%);
    width: min(420px, calc(100% - 32px));
    padding: 20px;
    display: grid;
    gap: 10px;
  }
  .confirm h3,
  .confirm p {
    margin: 0;
  }
  .nt {
    display: flex;
    gap: 8px;
    align-items: center;
    font-weight: 600;
    font-size: 14px;
  }
  .confirm .acts {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: end;
    gap: 16px;
    margin-bottom: 16px;
  }
  .top p {
    margin: 8px 0 0;
  }
  .nav {
    display: flex;
    gap: 6px;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    margin-bottom: 14px;
    font-size: 12.5px;
    color: var(--ink-2);
  }
  .legend i {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 3px;
    background: var(--tone-soft);
    border: 1.5px solid var(--tone);
    margin-right: 6px;
    vertical-align: -1px;
  }
  .week {
    padding: 0 0 12px;
    overflow: hidden;
  }
  .heads,
  .body {
    display: grid;
    grid-template-columns: 56px repeat(7, 1fr);
  }
  .heads {
    border-bottom: 1px solid var(--line-2);
  }
  .dh {
    display: grid;
    justify-items: center;
    padding: 12px 0 10px;
    gap: 2px;
  }
  .dh small {
    font-size: 12px;
    color: var(--ink-3);
    font-weight: 600;
  }
  .dh b {
    font-size: 20px;
    font-variation-settings: 'wdth' 115;
    width: 36px;
    height: 36px;
    display: grid;
    place-items: center;
    border-radius: 50%;
  }
  .dh.today b {
    background: var(--blue);
    color: #fff;
  }
  .body {
    position: relative;
    margin-top: 10px;
  }
  .gutter {
    position: relative;
  }
  .gutter span {
    position: absolute;
    right: 8px;
    transform: translateY(-50%);
    font-size: 11px;
    color: var(--ink-3);
  }
  .daycol {
    position: relative;
    border-left: 1px solid var(--line-2);
  }
  .daycol.today {
    background: color-mix(in srgb, var(--blue-soft) 40%, transparent);
  }
  .hl {
    position: absolute;
    left: 0;
    right: 0;
    border-top: 1px dashed var(--line-2);
  }
  .now {
    position: absolute;
    left: -4px;
    right: 0;
    height: 2px;
    background: var(--red);
    z-index: 2;
  }
  .now::before {
    content: '';
    position: absolute;
    left: 0;
    top: -3px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--red);
  }
  .busy {
    position: absolute;
    left: 2px;
    right: 2px;
    z-index: 0;
    padding: 2px 6px;
    border-radius: 6px;
    font-size: 11px;
    color: var(--ink-3);
    overflow: hidden;
    pointer-events: auto;
    background: repeating-linear-gradient(135deg, var(--surface) 0 6px, var(--raised) 6px 12px);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .busy.own {
    background: var(--raised);
    color: var(--ink-2);
  }
  .busy span {
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ev {
    position: absolute;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
    padding: 4px 7px;
    border-radius: 8px;
    border: 0;
    border-left: 4px solid var(--tone);
    background: var(--tone-soft);
    text-align: left;
    font-size: 12px;
    overflow: hidden;
    transition: transform 0.15s var(--ease-out), box-shadow 0.15s;
  }
  .ev.pending {
    background: var(--raised);
    border-left-color: var(--blue);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .ev:hover {
    transform: scale(1.03);
    box-shadow: var(--shadow);
    z-index: 3;
  }
  .ev.short {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    padding: 2px 7px;
  }
  .ev.short span.num {
    flex: none;
    font-size: 11px;
  }
  .ev b {
    font-size: 12.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }
  .ev span {
    color: var(--ink-2);
  }
  .ev .r {
    position: absolute;
    right: 5px;
    top: 5px;
    color: var(--red);
  }
  .agenda {
    display: none;
  }
  @media (max-width: 900px) {
    .week,
    .legend {
      display: none;
    }
    .agenda {
      display: block;
    }
    .agenda h3 {
      font-size: 14px;
      color: var(--ink-2);
      margin: 18px 0 8px;
    }
    .agenda h3.today {
      color: var(--blue);
    }
    .alist {
      display: grid;
      gap: 8px;
    }
  }
</style>
