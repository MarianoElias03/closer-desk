<script>
  import { dictate } from '$lib/dictate.js';
  // A team: the leaderboard, then its timeline (posts with likes and comments, and calls up for review),
  // then invites. Team settings open in a side panel: everyone picks which of their offers count; the
  // owner and admins also get the name, member limit and closers. A new member picks offers first.
  import { ask } from '$lib/confirm.svelte.js';
  import { fade, fly } from 'svelte/transition';
  import { goto, invalidateAll } from '$app/navigation';
  import Icon from '$lib/components/Icon.svelte';
  import Avatar from '$lib/components/Avatar.svelte';
  import { money, pct, relative } from '$lib/fmt.js';
  import { CALL_OUTCOMES } from '$lib/stats.js';
  import { toast } from '$lib/toast.svelte.js';
  import { dayKey, addDays, wallIso } from '$lib/time.js';

  let { data } = $props();
  const s = $derived(data.settings);
  const manager = $derived(!!s?.canManage);
  const owner = $derived(data.myRole === 'owner');
  let link = $state('');
  let busy = $state(false);
  let picked = $state(data.myOffers.filter((o) => o.counted).map((o) => o.id));
  let newName = $state(data.team.name);
  let maxMembers = $state(data.settings?.maxMembers ?? '');
  let post = $state('');
  let comment = $state({}); // post id -> draft
  let openComments = $state([]); // post ids with comments open
  $effect(() => {
    picked = data.myOffers.filter((o) => o.counted).map((o) => o.id);
  });
  const fresh = $derived(data.feed.filter((x) => x.isNew).length);
  // scheduling a call with everyone: on your own Google Calendar, with Meet or Zoom from your connections
  const mo = $derived(data.meetingOptions);
  const zone = $derived(data.tz);
  const invitees = $derived(data.members.filter((m) => m.id !== data.me).length);
  let planning = $state(false);
  let mt = $state({ title: 'Team call', day: '', time: '10:00', minutes: 30, video: '', calendar: '', agenda: '' });
  function startPlanning() {
    mt = { title: 'Team call', day: addDays(dayKey(Date.now(), zone), 1), time: '10:00', minutes: 30, video: mo.meet ? 'meet' : mo.zoom ? 'zoom' : '', calendar: mo.calendars[0]?.acct ?? '', agenda: '' };
    planning = true;
  }
  async function schedule(e) {
    e.preventDefault();
    if (!mt.video) return;
    const j = await call('/meetings', 'schedule', { title: mt.title, agenda: mt.agenda, start: wallIso(mt.day, mt.time, zone), minutes: Number(mt.minutes), video: mt.video, calendar: mt.calendar });
    if (!j) return;
    planning = false;
    toast(j.invited ? `Scheduled. Calendar invites went to ${j.invited} ${j.invited === 1 ? 'person' : 'people'}.` : 'Scheduled. It\'s on the timeline.');
    for (const w of j.warns || []) toast(w, 'error');
    invalidateAll();
  }
  async function cancelMeet(m) {
    const j = await call('/meetings', 'cancel', { meetingId: m.id }, `Cancel ${m.title}? Everyone invited gets a cancellation from Google.`, 'Yes, cancel it');
    if (!j) return;
    toast('Cancelled');
    for (const w of j.warns || []) toast(w, 'error');
    invalidateAll();
  }
  const whenLong = (iso) => new Date(iso).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: zone });
  const live = (m) => Date.parse(m.start) - 10 * 60e3 < Date.now() && Date.now() < Date.parse(m.end);
  const full = $derived(!!s?.maxMembers && data.members.length >= s.maxMembers);
  let settingsOpen = $state(false);
  const keys = (e) => settingsOpen && e.key === 'Escape' && !e.target.closest('input, textarea, select') && (settingsOpen = false);

  const PERIODS = [
    ['week', 'Week'],
    ['month', 'Month'],
    ['last-month', 'Last month'],
    ['all', 'All time']
  ];
  const COLS = [
    ['cash', 'Cash', (m) => money(m.cash)],
    ['closed', 'Closed', (m) => m.closed],
    ['closeRate', 'Close rate', (m) => pct(m.closeRate, 0)],
    ['showRate', 'Show rate', (m) => pct(m.showRate, 0)],
    ['calls', 'Calls', (m) => m.calls],
    ['dials', 'Dials', (m) => m.dials],
    ['booked', 'Booked', (m) => m.booked]
  ];
  const col = $derived(COLS.find((c) => c[0] === data.sort) || COLS[0]);
  // find a teammate by their name or username
  let find = $state('');
  const matches = (m) => {
    const q = find.trim().toLowerCase().replace(/^@/, '');
    return !q || m.name.toLowerCase().includes(q) || (m.username || '').toLowerCase().includes(q);
  };
  const ranked = $derived([...data.members].sort((a, b) => (b[data.sort] ?? -1) - (a[data.sort] ?? -1) || b.cash - a.cash || a.name.localeCompare(b.name)));
  const url = (p, so) => `?p=${p}&s=${so}`;

  async function call(path, action, extra = {}, confirmText, yes = 'Yes') {
    if (confirmText && !(await ask(confirmText, { yes }))) return null;
    busy = true;
    try {
      const r = await fetch(`/api/teams/${data.team.id}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...extra }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'That did not work');
      return j;
    } catch (e) {
      toast(e.message, 'error');
      return null;
    } finally {
      busy = false;
    }
  }
  const act = (action, extra, confirmText, yes) => call('', action, extra, confirmText, yes);
  const feed = (action, extra, confirmText) => call('/feed', action, extra, confirmText, 'Yes, delete');

  async function invite() {
    const j = await act('invite', {}, link ? 'Make a new link? The old one stops working.' : null);
    if (!j) return;
    link = j.link;
    try {
      await navigator.clipboard.writeText(j.link);
      toast(`Link copied. It works for ${j.days} days.`);
    } catch {}
  }
  async function saveOffers() {
    if (await act('offers', { offerIds: picked })) (toast('Saved'), invalidateAll());
  }
  const toggle = (id) => (picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  async function leave() {
    if (await act('leave', {}, owner ? `Leave ${data.team.name}? Someone else becomes the owner (or the team is deleted if you're the last one).` : `Leave ${data.team.name}?`, 'Yes, leave')) goto('/teams');
  }
  async function del() {
    if (await act('delete', {}, `Delete ${data.team.name} for everyone? Nobody's own data is touched.`, 'Yes, delete')) goto('/teams');
  }
  async function share(e) {
    e.preventDefault();
    if (!post.trim()) return;
    if (await feed('post', { text: post })) ((post = ''), invalidateAll());
  }
  async function like(p) {
    if (await feed('like', { postId: p.id })) invalidateAll();
  }
  async function reply(e, p) {
    e.preventDefault();
    if (!comment[p.id]?.trim()) return;
    if (await feed('comment', { postId: p.id, text: comment[p.id] })) ((comment[p.id] = ''), invalidateAll());
  }
  async function seen() {
    if (await feed('seen')) (toast('All caught up'), invalidateAll());
  }
  const showComments = (p) => (openComments = openComments.includes(p.id) ? openComments.filter((x) => x !== p.id) : [...openComments, p.id]);
  const when = (iso) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
</script>

<svelte:window onkeydown={keys} />

<svelte:head><title>{data.team.name} · Closer Desk</title></svelte:head>

<p class="back"><a href="/teams">Teams</a></p>
<header class="top">
  <div>
    <h1>{data.team.name}</h1>
    <p class="muted">
      {#if s?.org}<span class="chip org">Organisation · {s.org.offerName}</span>{/if}
      {data.members.length}{s?.maxMembers ? ` of ${s.maxMembers}` : ''} closer{data.members.length === 1 ? '' : 's'} · you're {data.myRole === 'member' ? 'a member' : `the ${data.myRole}`}
    </p>
  </div>
  {#if fresh}<button class="btn small" onclick={seen} disabled={busy}><Icon name="check" size={14} />Acknowledge all ({fresh} new)</button>{/if}
</header>

{#if s && !s.setupDone && data.myOffers.length}
  <!-- the first time in a team: which offers count for it -->
  <section class="panel setup">
    <h2>Welcome to {data.team.name}</h2>
    <p>Pick which of your offers count for this team. Only their totals show on the leaderboard (calls, closes, cash, dials), never your leads or calls. You can change this later in Team settings.</p>
    <ul class="offers">
      {#each data.myOffers as o (o.id)}
        <li><label><input type="checkbox" checked={picked.includes(o.id) || o.org} disabled={o.org} onchange={() => toggle(o.id)} /> {o.name}{#if o.org}<span class="faint small"> (this organisation's offer, always counts)</span>{/if}</label></li>
      {/each}
    </ul>
    <button class="btn small primary" disabled={busy} onclick={saveOffers}>Save and continue</button>
  </section>
{/if}

<div class="page">
    <section class="panel">
      <div class="head lbhead"><h2>Leaderboard</h2>{#if manager}<a class="btn small" href="/teams/{data.team.id}/report"><Icon name="chart" size={14} />Team report</a>{/if}</div>
      <nav class="periods" aria-label="Period">{#each PERIODS as [k, label]}<a href={url(k, data.sort)} class:on={data.period === k}>{label}</a>{/each}</nav>
      <label class="rankby">Rank by
        <select value={data.sort} onchange={(e) => goto(url(data.period, e.currentTarget.value), { noScroll: true, keepFocus: true })}>
          {#each COLS as [k, label]}<option value={k}>{label}</option>{/each}
        </select>
      </label>
      {#if data.members.length > 3}
        <input class="find" type="search" bind:value={find} placeholder="Find someone by name or @username" aria-label="Find someone in the team" />
      {/if}
      <ol class="board">
        {#each ranked as m, i (m.id)}
          {#if matches(m)}
          <li class:mine={m.id === data.me}>
            <span class="rk">{i + 1}</span><a class="plink" href="/u/{m.username}" aria-label="{m.name}'s profile"><Avatar profile={m.profile} size={26} /></a>
            <span class="bn"><a class="plink" href="/u/{m.username}">{m.name}</a><span class="faint small uname">@{m.username}</span>{#if !m.offers}<span class="faint small uname">· no offers counted</span>{/if}</span>
            <b class="num">{col[2](m)}</b>
          </li>
          {/if}
        {/each}
      </ol>
      {#if find.trim() && !ranked.some(matches)}<p class="faint small">Nobody in {data.team.name} matches "{find.trim()}".</p>{/if}
    </section>

  <section class="panel">
    <div class="mhead">
      <h2>Team calls</h2>
      {#if !planning}<button class="btn small primary" onclick={startPlanning}><Icon name="calendar" size={14} />Schedule a call</button>{/if}
    </div>
    {#if planning}
      <form class="plan" onsubmit={schedule}>
        <label class="field wide">What's it about<input bind:value={mt.title} maxlength="120" required /></label>
        <div class="prow">
          <label class="field">Day<input type="date" bind:value={mt.day} min={dayKey(Date.now(), zone)} required /></label>
          <label class="field">Time<input type="time" bind:value={mt.time} required /></label>
          <label class="field">Length
            <select bind:value={mt.minutes}>{#each [15, 30, 45, 60, 90, 120] as n}<option value={n}>{n < 60 ? `${n} min` : `${n / 60} hr${n > 60 ? 's' : ''}`}</option>{/each}</select>
          </label>
        </div>
        <fieldset class="vids">
          <legend>Video</legend>
          <label class="vid" class:off={!mo.meet} class:on={mt.video === 'meet'}>
            <input type="radio" name="video" value="meet" bind:group={mt.video} disabled={!mo.meet} />
            <span><b>Google Meet</b><small>{mo.meet ? 'A Meet link on the calendar invite' : 'Connect a Google calendar in Settings first'}</small></span>
          </label>
          <label class="vid" class:off={!mo.zoom} class:on={mt.video === 'zoom'}>
            <input type="radio" name="video" value="zoom" bind:group={mt.video} disabled={!mo.zoom} />
            <span><b>Zoom</b><small>{mo.zoom ? 'A new meeting on your Zoom account' : 'Connect Zoom in Settings first'}</small></span>
          </label>
        </fieldset>
        {#if mo.calendars.length > 1}
          <label class="field wide">Put it on<select bind:value={mt.calendar}>{#each mo.calendars as c (c.acct)}<option value={c.acct}>{c.label}</option>{/each}</select></label>
        {/if}
        <label class="field wide">Agenda <span class="faint">(optional)</span><textarea use:dictate bind:value={mt.agenda} rows="2" maxlength="2000" placeholder="What you'll go over"></textarea></label>
        <p class="faint small">
          {#if mo.calendars.length}Everyone else in {data.team.name} ({invitees} {invitees === 1 ? 'person' : 'people'}) gets a calendar invite at their confirmed email, and it goes on the timeline with a notification.{:else if mo.zoom}No Google calendar is connected, so there's no calendar invite: the Zoom link goes on the timeline, with a notification to everyone.{/if}
          Times are in {zone.replace(/_/g, ' ')}.
        </p>
        {#if !mo.meet && !mo.zoom}<p class="small warnline">Connect a Google calendar or Zoom in <a href="/settings">Settings</a> to schedule calls.</p>{/if}
        <div class="pacts">
          <button type="button" class="btn small ghost" onclick={() => (planning = false)}>Cancel</button>
          <button class="btn small primary" disabled={busy || !mt.video}>Schedule and invite</button>
        </div>
      </form>
    {/if}
    {#if data.meetings.length}
      <ul class="meets">
        {#each data.meetings as m (m.id)}
          <li>
            <span class="mi"><Icon name="video" size={16} /></span>
            <span class="mt"><b>{m.title}</b><span class="faint small">{whenLong(m.start)} · {m.video === 'zoom' ? 'Zoom' : 'Google Meet'} · by {data.members.find((x) => x.id === m.organiserId)?.name || 'someone'}</span></span>
            {#if m.joinUrl}<a class="btn small" class:primary={live(m)} href={m.joinUrl} target="_blank" rel="noopener">Join</a>{/if}
            {#if m.canCancel}<button class="btn small ghost danger" disabled={busy} onclick={() => cancelMeet(m)} aria-label="Cancel {m.title}"><Icon name="trash" size={13} /></button>{/if}
          </li>
        {/each}
      </ul>
    {:else if !planning}
      <p class="faint small">No calls coming up. Schedule one and everyone gets an invite.</p>
    {/if}
  </section>

  <h2 class="sec">Timeline</h2>
    <form class="panel composer" onsubmit={share}>
      <Avatar profile={data.members.find((m) => m.id === data.me)?.profile} size={38} />
      <div class="cbody">
        <textarea use:dictate bind:value={post} rows="2" maxlength="2000" placeholder="Share a win, a question or something you learned on a call"></textarea>
        <div class="crow"><span class="faint small">Everyone in {data.team.name} sees it.</span><button class="btn small primary" disabled={busy || !post.trim()}>Post</button></div>
      </div>
    </form>

    {#each data.feed as it (it.id)}
      <article class="panel item" class:new={it.isNew}>
        <header class="ih">
          <a class="plink" href="/u/{it.author.username}" aria-label="{it.author.name || it.author.username}'s profile"><Avatar profile={it.author} size={36} /></a>
          <span class="iw"><a class="plink" href="/u/{it.author.username}"><b>{it.author.name || it.author.username}</b></a><span class="faint small">{it.kind === 'review' ? 'put a call up for review' : it.kind === 'meeting' ? 'scheduled a team call' : 'posted'} · {relative(it.at)}</span></span>
          {#if it.isNew}<span class="newtag">New</span>{/if}
          {#if it.kind === 'post' && it.canDelete}
            <button class="btn small ghost danger" onclick={async () => (await feed('delete-post', { postId: it.id }, 'Delete this post and its comments?')) && invalidateAll()} title="Delete post"><Icon name="trash" size={14} />Delete</button>
          {/if}
        </header>
        {#if it.kind === 'post'}
          <p class="text">{it.text}</p>
          <div class="iacts">
            <button class="react" class:on={it.liked} onclick={() => like(it)} aria-pressed={it.liked}><Icon name="spark" size={14} />{it.liked ? 'Liked' : 'Like'}{it.likes ? ` · ${it.likes}` : ''}</button>
            <button class="react" onclick={() => showComments(it)}><Icon name="chat" size={14} />{it.comments.length ? `${it.comments.length} comment${it.comments.length === 1 ? '' : 's'}` : 'Comment'}</button>
          </div>
          {#if openComments.includes(it.id) || it.comments.length}
            <ul class="comments">
              {#each it.comments as c (c.id)}
                <li>
                  <a class="plink" href="/u/{c.author.username}" aria-label="{c.author.name || c.author.username}'s profile"><Avatar profile={c.author} size={26} /></a>
                  <div class="cb"><a class="plink" href="/u/{c.author.username}"><b>{c.author.name || c.author.username}</b></a> <span class="faint small">{relative(c.at)}</span><p>{c.text}</p></div>
                  {#if c.canDelete}<button class="btn small ghost danger" onclick={async () => (await feed('delete-comment', { commentId: c.id }, 'Delete this comment?')) && invalidateAll()} aria-label="Delete comment"><Icon name="trash" size={13} /></button>{/if}
                </li>
              {/each}
            </ul>
            <form class="reply" onsubmit={(e) => reply(e, it)}>
              <input bind:value={comment[it.id]} maxlength="1000" placeholder="Write a comment" aria-label="Write a comment" />
              <button class="btn small" disabled={busy || !comment[it.id]?.trim()}>Reply</button>
            </form>
          {/if}
        {:else if it.kind === 'meeting'}
          {@const m = it.meeting}
          <div class="rcall">
            <span class="ri mtg"><Icon name="video" size={18} /></span>
            <span class="rt"><span><b>{m.title}</b> · {whenLong(m.start)}</span>{#if m.agenda}<span class="rask">{m.agenda}</span>{/if}<span class="faint small">{m.video === 'zoom' ? 'Zoom' : 'Google Meet'}{m.invited ? `, invites sent to ${m.invited}` : ''}</span></span>
            {#if m.joinUrl && Date.parse(m.end) > Date.now()}<a class="go" href={m.joinUrl} target="_blank" rel="noopener">Join</a>{/if}
          </div>
        {:else}
          {@const r = it.call}
          {@const o = CALL_OUTCOMES.find((x) => x.key === r.outcome)}
          <a class="rcall" href="/teams/{data.team.id}/calls/{encodeURIComponent(r.callId)}">
            <span class="ri"><Icon name="record" size={18} /></span>
            <span class="rt"><span><b>{r.prospect}</b> · {when(r.start)}{#if o && r.outcome !== 'pending'} · {o.label}{/if}</span>{#if r.ask}<span class="rask">“{r.ask}”</span>{/if}<span class="faint small">{r.notes ? `${r.notes} note${r.notes === 1 ? '' : 's'}, last ${relative(r.lastNote)}` : 'No notes yet'}</span></span>
            <span class="go">Listen and review</span>
          </a>
        {/if}
      </article>
    {:else}
      <p class="faint empty">Nothing here yet. Post something, or put one of your calls up for review from its page (Team review).</p>
    {/each}

  {#if s?.canInvite}
    <!-- only people who can send invites see this (the owner picks who in Team settings) -->
    <section class="panel">
      <h2>Invites</h2>
      <p class="spots">
        <span><b>{data.members.length}{s?.maxMembers ? ` of ${s.maxMembers}` : ''}</b>&nbsp;closer{data.members.length === 1 ? '' : 's'}{s?.maxMembers ? '' : ', no limit'}.</span>
        {#if full}<span class="fulltag">Full</span>{:else if s?.maxMembers}{s.maxMembers - data.members.length} spot{s.maxMembers - data.members.length === 1 ? '' : 's'} left.{/if}
      </p>
      <div class="invite">
        <button class="btn primary small" disabled={busy || full} onclick={invite}><Icon name="link" size={14} />{link ? 'New invite link' : 'Invite link'}</button>
        {#if data.team.invite_expires}<button class="btn small ghost" disabled={busy} onclick={async () => (await act('stop-invite')) && ((link = ''), invalidateAll())}>Turn off the link</button>{/if}
      </div>
      {#if full}<p class="faint small">{manager ? 'Raise the limit in Team settings to invite more.' : 'The team is full.'}</p>{:else if data.team.invite_expires && !link}<p class="faint small">A link is live. Make a new one to copy it again (the old one stops working).</p>{/if}
      {#if link}<p class="linkbox"><code>{link}</code><button class="btn small" onclick={() => navigator.clipboard.writeText(link).then(() => toast('Copied'))}>Copy</button></p>{/if}
    </section>
  {/if}

  <button class="btn setbtn" onclick={() => (settingsOpen = true)}><Icon name="settings" size={16} />Team settings</button>
</div>

{#if settingsOpen}
  <button class="scrim" aria-label="Close" onclick={() => (settingsOpen = false)} transition:fade={{ duration: 150 }}></button>
  <div class="sheet" role="dialog" aria-modal="true" aria-label="Team settings" transition:fly={{ x: 420, duration: 220 }}>
    <header class="sh">
      <h2>Team settings</h2>
      <button class="btn small ghost" onclick={() => (settingsOpen = false)} aria-label="Close"><Icon name="x" size={16} /></button>
    </header>

    <section>
      <h3>Your offers in this team</h3>
      <p class="faint small">Whose numbers count on the leaderboard. Only totals are shared, never your leads or calls. Archived offers never count.</p>
      {#if data.myOffers.length}
        <ul class="offers">
          {#each data.myOffers as o (o.id)}
            <li><label><input type="checkbox" checked={picked.includes(o.id) || o.org} disabled={o.org} onchange={() => toggle(o.id)} /> {o.name}{#if o.org}<span class="faint small"> (organisation offer, always counts)</span>{/if}</label></li>
          {/each}
        </ul>
        <button class="btn small" disabled={busy} onclick={saveOffers}>Save</button>
      {:else}<p class="faint small">You have no active offers.</p>{/if}
    </section>

    {#if manager}
      <section>
        <h3>Team</h3>
        <form class="row" onsubmit={async (e) => (e.preventDefault(), (await act('rename', { name: newName })) && (toast('Renamed'), invalidateAll()))}>
          <label class="field">Team name<input bind:value={newName} maxlength="60" required /></label>
          <button class="btn small" disabled={busy}>Save</button>
        </form>
        <form class="row" onsubmit={async (e) => (e.preventDefault(), (await act('settings', { maxMembers })) && (toast('Saved'), invalidateAll()))}>
          <label class="field">Most people in the team<input type="number" min="1" bind:value={maxMembers} placeholder="No limit" /></label>
          <button class="btn small" disabled={busy}>Save</button>
        </form>
        {#if owner}
          <fieldset class="imode">
            <legend>Who can send invite links</legend>
            {#each [['open', 'Open', 'Anyone in the team'], ['restricted', 'Restricted', 'You, admins and the people you pick below'], ['closed', 'Closed', 'Only you']] as [k, label, hint]}
              <label class:on={s.inviteMode === k}><input type="radio" name="imode" checked={s.inviteMode === k} disabled={busy} onchange={async () => (await act('invite-mode', { mode: k })) && (toast(`Invites: ${label.toLowerCase()}`), invalidateAll())} /><span><b>{label}</b><small>{hint}</small></span></label>
            {/each}
          </fieldset>
        {/if}
        {#if s?.org}<p class="faint small">The organisation's offer ({s.org.offerName}): change its packages, keywords, pre-call box and scoring from your copy in <a href="/offers">Offers</a>. Changes reach everyone's copy straight away.</p>{/if}
      </section>

      <section>
        <h3>Closers</h3>
        <p class="faint small">{owner ? 'Admins can invite, remove members and change these settings' + (s?.org ? ' and the organisation offer' : '') + '.' : 'Only the owner can make admins.'}</p>
        <ul class="members">
          {#each data.members as m (m.id)}
            <li>
              <a class="plink" href="/u/{m.username}" aria-label="{m.name}'s profile"><Avatar profile={m.profile} size={28} /></a>
              <span class="mn"><a class="plink" href="/u/{m.username}"><b>{m.name}</b></a><span class="faint small">@{m.username} · {m.role}{m.role === 'member' && s?.inviteMode === 'restricted' && m.canInvite ? ' · can invite' : ''}</span></span>
              {#if m.role === 'member' && s?.inviteMode === 'restricted'}
                <button class="btn small ghost" disabled={busy} onclick={async () => (await act('member-invite', { userId: m.id, on: !m.canInvite })) && invalidateAll()}>{m.canInvite ? 'Stop invites' : 'Let invite'}</button>
              {/if}
              {#if m.id !== data.me && m.role !== 'owner'}
                <span class="macts">
                  {#if owner}
                    {#if m.role === 'admin'}<button class="btn small ghost" disabled={busy} onclick={async () => (await act('role', { userId: m.id, role: 'member' })) && invalidateAll()}>Make member</button>
                    {:else}<button class="btn small ghost" disabled={busy} onclick={async () => (await act('role', { userId: m.id, role: 'admin' })) && invalidateAll()}>Make admin</button>{/if}
                  {/if}
                  {#if owner || m.role === 'member'}<button class="btn small ghost danger" disabled={busy} onclick={async () => (await act('remove', { userId: m.id }, `Remove ${m.name} from the team?`, 'Yes, remove')) && invalidateAll()} aria-label="Remove {m.name}"><Icon name="trash" size={13} /></button>{/if}
                </span>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <section class="leave">
      <button class="btn small ghost" disabled={busy} onclick={leave}>Leave team</button>
      {#if owner}<button class="btn small ghost danger" disabled={busy} onclick={del}><Icon name="trash" size={14} />Delete team</button>{/if}
    </section>
  </div>
{/if}

<style>
  .back {
    margin: 0 0 6px;
    font-size: 14px;
  }
  .back a::before {
    content: '← ';
  }
  .top {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 18px;
  }
  .top h1 {
    margin: 0;
  }
  .top p {
    margin: 6px 0 0;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .chip.org {
    font-size: 12px;
    font-weight: 700;
    padding: 2px 10px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--blue) 12%, transparent);
    color: var(--blue);
  }
  .panel {
    padding: 18px;
  }
  h2 {
    margin: 0 0 8px;
    font-size: 18px;
  }
  h3 {
    margin: 10px 0 4px;
    font-size: 15px;
  }
  .small {
    font-size: 12.5px;
  }
  .setup {
    margin-bottom: 18px;
    border: 1.5px solid var(--blue);
    display: grid;
    gap: 8px;
    justify-items: start;
  }
  .setup p {
    margin: 0;
  }
  .page {
    display: grid;
    gap: 14px;
    max-width: 820px;
  }
  .sec {
    margin: 10px 0 0;
  }
  /* writing a post */
  .composer {
    display: flex;
    gap: 12px;
    align-items: flex-start;
  }
  .cbody {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 8px;
  }
  .cbody textarea,
  .reply input {
    width: 100%;
    font: inherit;
    font-size: 14.5px;
    padding: 9px 11px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--raised, #fff);
    color: var(--ink);
    resize: vertical;
  }
  .crow {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  /* the timeline */
  .item {
    display: grid;
    gap: 10px;
  }
  .item.new {
    box-shadow: inset 3px 0 0 var(--blue);
  }
  .ih {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .iw {
    flex: 1;
    min-width: 0;
    display: grid;
  }
  .newtag {
    font-size: 11px;
    font-weight: 800;
    padding: 2px 8px;
    border-radius: 99px;
    background: var(--blue);
    color: #fff;
  }
  .text {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: 15px;
    line-height: 1.5;
  }
  .iacts {
    display: flex;
    gap: 6px;
    border-top: 1px solid var(--line);
    padding-top: 8px;
  }
  .react {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--ink-2);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .react:hover {
    background: var(--iron-soft);
  }
  .react.on {
    color: var(--blue);
  }
  .comments {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .comments li {
    display: flex;
    gap: 8px;
    align-items: flex-start;
  }
  .cb {
    flex: 1;
    min-width: 0;
    padding: 6px 10px;
    border-radius: 10px;
    background: var(--iron-soft);
    font-size: 13.5px;
  }
  .cb p {
    margin: 2px 0 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .reply {
    display: flex;
    gap: 6px;
  }
  .rcall {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 12px;
    color: inherit;
    text-decoration: none;
  }
  .rcall:hover {
    border-color: var(--blue);
  }
  .ri {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--red) 12%, transparent);
    color: var(--red);
    flex: none;
  }
  .rt {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 2px;
    font-size: 14px;
  }
  .rask {
    font-style: italic;
    color: var(--ink-2);
  }
  .go {
    font-weight: 700;
    font-size: 13px;
    color: var(--blue);
    white-space: nowrap;
  }
  .empty {
    padding: 12px 4px;
  }
  /* side: leaderboard, closers, settings */
  .periods {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-bottom: 8px;
  }
  .periods a {
    padding: 4px 9px;
    border-radius: 8px;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink-2);
    text-decoration: none;
  }
  .periods a.on {
    background: var(--ink);
    color: var(--chalk);
  }
  .rankby {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 600;
    margin-bottom: 8px;
  }
  .rankby select {
    height: 30px;
    border-radius: 8px;
    border: 1px solid var(--line);
    background: var(--raised, #fff);
    color: var(--ink);
    padding: 0 8px;
    font: inherit;
    font-size: 13px;
  }
  .board,
  .members,
  .offers {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  .board li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 6px;
    border-radius: 8px;
  }
  .board li.mine {
    background: color-mix(in srgb, var(--blue) 9%, transparent);
  }
  .rk {
    width: 18px;
    text-align: center;
    font-weight: 800;
    color: var(--ink-3);
    font-size: 13px;
  }
  /* the gap between a name and its @username (a leading space inside a tag gets trimmed) */
  .uname {
    margin-left: 6px;
    font-weight: 500;
  }
  .bn {
    flex: 1;
    min-width: 0;
    font-size: 14px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .members li {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .mn {
    flex: 1;
    min-width: 0;
    display: grid;
    font-size: 14px;
  }
  .macts {
    display: inline-flex;
    gap: 2px;
  }
  .invite {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 12px;
  }
  .linkbox {
    display: flex;
    gap: 6px;
    align-items: center;
    margin: 8px 0 0;
  }
  .linkbox code {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    padding: 6px 8px;
    border-radius: 8px;
    background: var(--iron-soft);
  }
  .row {
    display: flex;
    gap: 8px;
    align-items: flex-end;
    margin-top: 8px;
  }
  .row .field {
    flex: 1;
    min-width: 0;
  }
  .offers label {
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 14px;
  }
  .offers {
    margin: 6px 0 10px;
  }
  .leave {
    display: flex;
    gap: 6px;
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }
  .mhead {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
  }
  .mhead h2 {
    margin: 0;
  }
  .plan {
    display: grid;
    gap: 10px;
    padding: 12px;
    margin-bottom: 10px;
    border: 1px solid var(--line);
    border-radius: 12px;
  }
  .prow {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: 8px;
  }
  .plan textarea {
    width: 100%;
    font: inherit;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--raised, #fff);
    color: var(--ink);
    resize: vertical;
  }
  .vids {
    border: 0;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 8px;
  }
  .vids legend {
    font-size: 13px;
    font-weight: 600;
    margin-bottom: 6px;
  }
  .vid {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 10px 12px;
    border: 1.5px solid var(--line);
    border-radius: 10px;
    cursor: pointer;
  }
  .vid.on {
    border-color: var(--blue);
    background: var(--blue-soft);
  }
  .vid.off {
    opacity: 0.5;
    cursor: not-allowed;
    background: var(--iron-soft);
  }
  .vid span {
    display: grid;
    gap: 2px;
  }
  .vid small {
    font-size: 12px;
    color: var(--ink-2);
  }
  .vid input {
    margin-top: 3px;
  }
  .warnline {
    margin: 0;
    color: var(--red);
  }
  .pacts {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }
  .meets {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .meets li {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .mi {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 9px;
    background: var(--blue-soft);
    color: var(--blue);
    flex: none;
  }
  .mt {
    flex: 1;
    min-width: 0;
    display: grid;
  }
  .ri.mtg {
    background: var(--blue-soft);
    color: var(--blue);
  }
  /* a name or picture that opens someone's profile */
  .plink {
    color: inherit;
    text-decoration: none;
  }
  .plink:hover b,
  a.plink:hover {
    text-decoration: underline;
  }
  .lbhead {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    margin-bottom: 6px;
  }
  .lbhead h2 {
    margin: 0;
  }
  .find {
    width: 100%;
    height: 36px;
    margin-bottom: 8px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--raised);
    color: var(--ink);
    font: inherit;
    font-size: 14px;
  }
  .imode {
    border: 0;
    margin: 12px 0 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  .imode legend {
    font-size: 13px;
    font-weight: 600;
    margin-bottom: 4px;
  }
  .imode label {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 8px 10px;
    border: 1.5px solid var(--line);
    border-radius: 10px;
    cursor: pointer;
  }
  .imode label.on {
    border-color: var(--blue);
    background: var(--blue-soft);
  }
  .imode span {
    display: grid;
  }
  .imode small {
    font-size: 12px;
    color: var(--ink-2);
  }
  .imode input {
    margin-top: 3px;
  }
  .spots {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .fulltag {
    font-size: 11px;
    font-weight: 800;
    padding: 2px 8px;
    border-radius: 99px;
    background: var(--red-soft);
    color: var(--red);
  }
  .setbtn {
    justify-self: start;
  }
  /* team settings: a side panel */
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 60;
    border: 0;
    padding: 0;
    background: rgb(10 15 30 / 0.35);
    cursor: default;
  }
  .sheet {
    position: fixed;
    z-index: 61;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(440px, 100vw);
    overflow-y: auto;
    display: grid;
    align-content: start;
    gap: 14px;
    padding: 16px 18px 28px;
    background: var(--surface, #fff);
    border-left: 1px solid var(--line);
    box-shadow: -12px 0 32px rgb(10 15 30 / 0.12);
    /* one column that never grows past the panel (nothing scrolls sideways) */
    grid-template-columns: minmax(0, 1fr);
    overflow-x: hidden;
  }
  .sh {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .sh h2 {
    margin: 0;
  }
  .sheet section {
    border-top: 1px solid var(--line-2);
    padding-top: 12px;
  }
  .sheet section h3 {
    margin-top: 0;
  }
</style>
