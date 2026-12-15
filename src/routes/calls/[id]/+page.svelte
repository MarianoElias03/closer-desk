<script>
  import { ask as areYouSure } from '$lib/confirm.svelte.js';
  import { invalidateAll } from '$app/navigation';
  import Icon from '$lib/components/Icon.svelte';
  import CallFiles from '$lib/components/CallFiles.svelte';
  import CallReview from '$lib/components/CallReview.svelte';
  import CallDetails from '$lib/components/CallDetails.svelte';
  import CallEntries from '$lib/components/CallEntries.svelte';
  import CallTypeSwitch from '$lib/components/CallTypeSwitch.svelte';
  import GuestReviewForm from '$lib/components/GuestReviewForm.svelte';
  import { callEntries } from '$lib/callPicker.svelte.js';
  import { page } from '$app/state';
  import { openLead } from '$lib/leadPanel.svelte.js';
  import { CALL_OUTCOMES } from '$lib/stats.js';
  import { time, dayLabel, duration, relative } from '$lib/fmt.js';
  import { dayKey } from '$lib/time.js';
  import { toast } from '$lib/toast.svelte.js';

  let { data } = $props();
  // dialling or closing call; closing calls can be reviewed against your closer flow here
  let reviewing = $state(false);
  async function setType(type) {
    const r = await fetch(`/api/calls/${encodeURIComponent(data.call.id)}/type`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type }) });
    if (!r.ok) return toast('Could not change it', 'error');
    toast(type === 'closing' ? 'Marked as a closing call' : 'Marked as a dialling call');
    await invalidateAll();
  }
  async function saveOwnReview(body) {
    const r = await fetch(`/api/calls/${encodeURIComponent(data.call.id)}/review`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scores: body.scores, notes: body.notes, summary: body.summary, reviewer: body.name }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      toast(j.message || 'Could not save the review', 'error');
      return false;
    }
    toast('Review saved');
    reviewing = false;
    await invalidateAll();
    return true;
  }
  const call = $derived(data.call);
  const tz = $derived(data.tz);
  const outcome = $derived(CALL_OUTCOMES.find((o) => o.key === call.outcome));
  const api = $derived(`/api/calls/${encodeURIComponent(call.id)}`);

  async function post(path, body, method = 'POST') {
    try {
      const r = await fetch(`${api}/${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'That did not work');
      return j;
    } catch (e) {
      toast(e.message, 'error');
      return null;
    }
  }

  // ---- notes on the recordings ----
  async function addNote(fileId, at, text) {
    const j = await post('notes', { fileId, at, text });
    if (j) await invalidateAll();
    return !!j;
  }
  async function deleteNote(n) {
    if (!(await areYouSure(n.userId === data.me ? 'Delete this note?' : `Delete ${n.author}'s note?`))) return;
    if (await post(`notes?note=${n.id}`, null, 'DELETE')) invalidateAll();
  }

  // ---- share link ----
  let busy = $state(false);
  let showName = $state(data.share?.showName ?? false);
  $effect(() => {
    showName = data.share?.showName ?? false; // another recording's link
  });
  async function share(action) {
    if (action === 'make' && data.share && !(await areYouSure('Make a new link? The old one stops working.', { yes: 'Yes, new link', danger: false }))) return;
    if (action === 'stop' && !(await areYouSure('Stop the link? Anyone who has it can no longer open the call.', { yes: 'Yes, stop it' }))) return;
    busy = true;
    const j = await post('share', { action, showName, fileId: data.fileId });
    busy = false;
    if (!j) return;
    await invalidateAll();
    if (action === 'make') copy(j.share.url, 'Link copied. Anyone with it can listen, no account needed.');
    if (action === 'stop') toast('Link stopped');
  }
  async function copy(text, msg = 'Copied') {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg);
    } catch {
      toast('Could not copy it. Select the link and copy it.', 'error');
    }
  }

  // ---- reviews guests left on the share link ----
  async function dropGuestReview(r) {
    if (!(await areYouSure(`Delete ${r.reviewer}'s review?`))) return;
    if (await post(`guest-reviews?review=${r.id}`, null, 'DELETE')) (toast('Review deleted'), invalidateAll());
  }

  // ---- team review ----
  let pickTeam = $state(null); // the team being nominated to
  let ask = $state('');
  let teamName = $state(false);
  function openNominate(t) {
    pickTeam = t;
    ask = t.ask || '';
    teamName = t.showName;
  }
  async function nominate(e) {
    e.preventDefault();
    busy = true;
    const j = await post('teams', { action: 'nominate', teamId: pickTeam.id, ask, showName: teamName });
    busy = false;
    if (!j) return;
    toast(pickTeam.nominated ? 'Saved' : `Up for review in ${pickTeam.name}`);
    pickTeam = null;
    invalidateAll();
  }
  async function unnominate(t) {
    if (!(await areYouSure(`Take this call off ${t.name}'s review list? The team's ${t.notes} note${t.notes === 1 ? '' : 's'} on it go too.`, { yes: 'Yes, take it off' }))) return;
    if (await post('teams', { action: 'remove', teamId: t.id })) (toast('Taken off'), invalidateAll());
  }

  const hasMedia = $derived(call.files > 0);
  // which recording this page shows, and every call with this person (one row per recording)
  const rec = $derived(Math.max(1, Number(page.url.searchParams.get('r')) || 1));
  const entries = $derived(callEntries(data.related || []));
  // feedback from someone else: acknowledging clears the Reporting bubble for this call
  let acking = $state(false);
  async function ackFeedback() {
    acking = true;
    try {
      const r = await fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ callId: call.id }) });
      if (!r.ok) throw new Error('Could not save that');
      await invalidateAll();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      acking = false;
    }
  }
</script>

<svelte:head><title>{call.prospect} · Closer Desk</title></svelte:head>

<p class="back"><a href="/reporting/closing#calls" onclick={(e) => history.length > 1 && (e.preventDefault(), history.back())}>Back</a></p>
<header class="top">
  <span class="kind">{call.kind}</span>
  <h1>{call.prospect}{#if data.leadId}<button class="btn small leadbtn" onclick={() => openLead(data.leadId)}><Icon name="users" size={14} />Lead</button>{/if}</h1>
  <p class="muted">
    {dayLabel(dayKey(call.start, tz), { weekday: 'long', day: 'numeric', month: 'long' })}, {time(call.start, tz)} for {duration(call.start, call.end)}
    {#if outcome && call.outcome !== 'pending'}<span class="chip t-{outcome.tone}">{outcome.label}{call.subOutcome ? `: ${call.subOutcome}` : ''}</span>{/if}
  </p>
</header>

{#if data.feedback}
  <div class="fbnew" role="status">
    <Icon name="chat" size={16} />
    <span><b>{data.feedback.who.join(', ')}</b> left {data.feedback.fresh} new {data.feedback.fresh === 1 ? 'note or review' : 'notes and reviews'} on this call.</span>
    <button class="btn small" disabled={acking} onclick={ackFeedback}>Acknowledge</button>
  </div>
{/if}

<div class="cols">
  <div class="main">
    <section class="panel">
      <CallFiles
        {call}
        {rec}
        notes={data.notes}
        onaddnote={addNote}
        candelete={() => true}
        ondeletenote={deleteNote}
      />
      {#if data.notes.some((n) => n.fileId == null)}
        <h3 class="gen">Notes on the whole call</h3>
        <ul class="gnotes">
          {#each data.notes.filter((n) => n.fileId == null) as n (n.id)}
            <li><b>{n.author}</b>{#if n.team}<span class="faint">&nbsp;· {n.team}</span>{/if}<p>{n.text}</p></li>
          {/each}
        </ul>
      {/if}
      <p class="faint small hint">Press <b>Note</b> while it plays to mark a moment. Notes show as dots on the bar, a colour for each person; anyone you share it with sees them and can add their own.</p>
    </section>

    <section class="panel">
      <CallTypeSwitch type={call.callType} onchange={setType} />
    </section>

    {#if call.callType === 'closing'}
      <section class="panel">
        <div class="grhead">
          <h2>Call review</h2>
          {#if !reviewing && data.flow.length}<button class="btn small primary" onclick={() => (reviewing = true)}><Icon name="chart" size={14} />{call.review ? 'Review again' : 'Review this call'}</button>{/if}
        </div>
        {#if reviewing}
          <GuestReviewForm flow={data.flow} name={page.data.user?.profile?.name || page.data.user?.username || ''} onsave={saveOwnReview} oncancel={() => (reviewing = false)} />
        {:else if call.review}
          {#key call.id}<CallReview review={call.review} />{/key}
        {:else if data.flow.length}
          <p class="faint small">Score each part of the call against your closer flow, with a note on why.</p>
        {:else}
          <p class="faint small">Set up your closer flow under Reporting, Closer flow, to score calls against it.</p>
        {/if}
      </section>
    {/if}
    {#each data.guestReviews as r (r.id)}
      <section class="panel">
        <div class="grhead">
          <h2>Review by {r.reviewer} <span class="faint small">(from your share link)</span></h2>
          <button class="btn small ghost danger" onclick={() => dropGuestReview(r)} title="Delete this review"><Icon name="trash" size={14} />Delete</button>
        </div>
        <CallReview review={r} flowLink={false} />
      </section>
    {/each}

    <section class="panel">
      {#key call.id}<CallDetails {call} {tz} recordings={data.recordings} preForm={data.preForm} />{/key}
    </section>
  </div>

  <aside class="side">
    {#if entries.length > 1}
      <section class="panel">
        <h2><Icon name="list" size={17} /> Calls with {call.prospect.split(' ')[0]}</h2>
        <CallEntries {entries} {tz} current={{ id: call.id, rec: call.files > 1 ? rec : null }} />
      </section>
    {/if}
    <section class="panel">
      <h2><Icon name="link" size={17} /> Share link{#if call.files > 1}<span class="faint small">&nbsp;· Recording {rec}</span>{/if}</h2>
      <p class="faint small">Anyone with the link can play this recording and read its transcript, the review and the notes, and leave notes of their own under a screen name. No account needed. They never see your other recordings, contact details, form answers, cash or your call notes.</p>
      {#if !hasMedia && !call.review}<p class="small warn">Attach a recording first, there's nothing to listen to yet.</p>{/if}
      {#if data.share}
        <p class="linkbox"><code>{data.share.url}</code><button class="btn small" onclick={() => copy(data.share.url)}>Copy</button></p>
        <p class="faint small">Made {relative(data.share.createdAt)}{data.share.views ? ` · opened ${data.share.views} time${data.share.views === 1 ? '' : 's'}, last ${relative(data.share.lastView)}` : ' · not opened yet'}</p>
        <label class="check"><input type="checkbox" bind:checked={showName} onchange={() => share('name')} disabled={busy} />Show their first name</label>
        <div class="acts">
          <button class="btn small ghost" disabled={busy} onclick={() => share('make')}>New link</button>
          <button class="btn small ghost danger" disabled={busy} onclick={() => share('stop')}>Stop sharing</button>
        </div>
      {:else}
        <label class="check"><input type="checkbox" bind:checked={showName} disabled={busy} />Show their first name (otherwise "Prospect")</label>
        <button class="btn primary small" disabled={busy} onclick={() => share('make')}><Icon name="link" size={14} />Make a share link</button>
      {/if}
    </section>

    <section class="panel">
      <h2><Icon name="trophy" size={17} /> Team review</h2>
      {#if !data.teams.length}
        <p class="faint small">Put a call up for review and your team can listen and leave notes at moments in it. <a href="/teams">Join or start a team</a> first.</p>
      {:else}
        <p class="faint small">Your team can listen, read the transcript and leave notes at moments in the call. You get a notification for each note.</p>
        <ul class="teams">
          {#each data.teams as t (t.id)}
            <li>
              <div class="trow">
                <b>{t.name}</b>
                {#if t.nominated}
                  <span class="faint small">Up for review{t.notes ? ` · ${t.notes} note${t.notes === 1 ? '' : 's'}` : ''}</span>
                {/if}
              </div>
              {#if pickTeam?.id === t.id}
                <form class="nom" onsubmit={nominate}>
                  <label class="field">What should they listen for? (optional)<textarea bind:value={ask} rows="2" maxlength="500" placeholder="e.g. Lost them at the price. What would you have said?"></textarea></label>
                  <label class="check"><input type="checkbox" bind:checked={teamName} />Show their first name</label>
                  <span class="acts">
                    <button class="btn small primary" disabled={busy}>{t.nominated ? 'Save' : 'Put up for review'}</button>
                    <button type="button" class="btn small ghost" onclick={() => (pickTeam = null)}>Cancel</button>
                  </span>
                </form>
              {:else}
                <span class="acts">
                  {#if t.nominated}
                    <a class="btn small" href="/teams/{t.id}/calls/{encodeURIComponent(call.id)}">Open</a>
                    <button class="btn small ghost" onclick={() => openNominate(t)}>Edit</button>
                    <button class="btn small ghost" onclick={() => unnominate(t)}>Take off</button>
                  {:else}
                    <button class="btn small" onclick={() => openNominate(t)}>Put up for review</button>
                  {/if}
                </span>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </aside>
</div>

<style>
  .fbnew {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    margin: 0 0 14px;
    padding: 10px 14px;
    border-radius: var(--r-ctl);
    background: var(--blue-soft);
    color: var(--ink);
  }
  .fbnew span {
    flex: 1;
    min-width: 200px;
  }
  .back {
    margin: 0 0 6px;
    font-size: 14px;
  }
  .back a::before {
    content: '← ';
  }
  .top {
    margin-bottom: 18px;
  }
  .kind {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--blue);
  }
  h1 {
    margin: 2px 0 6px;
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
  }
  .grhead {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .grhead h2 {
    margin: 0;
  }
  .leadbtn {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    font-family: inherit;
    letter-spacing: 0;
  }
  .top p {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .chip {
    font-size: 12.5px;
    font-weight: 700;
    padding: 2px 10px;
    border-radius: 99px;
    background: var(--iron-soft);
  }
  .t-green {
    background: var(--green-soft);
  }
  .t-red {
    background: var(--red-soft);
  }
  .t-yellow {
    background: var(--yellow-soft);
  }
  .t-slate {
    background: var(--slate-soft);
  }
  .cols {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(260px, 340px);
    gap: 18px;
    align-items: start;
  }
  .main,
  .side {
    display: grid;
    gap: 18px;
    min-width: 0;
  }
  .side {
    position: sticky;
    top: 18px;
  }
  .panel {
    padding: 20px;
    min-width: 0;
  }
  h2 {
    display: flex;
    gap: 8px;
    align-items: center;
    margin: 0 0 8px;
    font-size: 16px;
  }
  .small {
    font-size: 12.5px;
  }
  .hint {
    margin: 10px 0 0;
  }
  .gen {
    margin: 16px 0 6px;
    font-size: 14px;
  }
  .gnotes {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 6px;
  }
  .gnotes li {
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--yellow-soft);
    font-size: 13px;
  }
  .gnotes p {
    margin: 2px 0 0;
    font-size: 14px;
    white-space: pre-wrap;
  }
  .warn {
    color: var(--red);
  }
  .linkbox {
    display: flex;
    gap: 8px;
    align-items: center;
    margin: 10px 0 6px;
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--iron-soft);
    min-width: 0;
  }
  .linkbox code {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12.5px;
  }
  .check {
    display: flex;
    gap: 8px;
    align-items: center;
    margin: 8px 0;
    font-size: 13px;
    font-weight: 600;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .danger {
    color: var(--red);
  }
  .teams {
    list-style: none;
    margin: 10px 0 0;
    padding: 0;
    display: grid;
    gap: 12px;
  }
  .teams li {
    display: grid;
    gap: 6px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--line);
  }
  .teams li:last-child {
    border: 0;
    padding: 0;
  }
  .trow {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    align-items: baseline;
  }
  .nom {
    display: grid;
    gap: 6px;
  }
  .nom textarea {
    width: 100%;
    font: inherit;
    font-size: 14px;
  }
  /* the side column (share link, team review) goes under the call once the middle gets narrow: the
     sidebar already takes ~240px, so that's well before the window itself is small */
  @media (max-width: 1180px) {
    .cols {
      grid-template-columns: minmax(0, 1fr);
    }
    .side {
      position: static;
    }
  }
  @media (max-width: 560px) {
    .panel {
      padding: 16px;
    }
  }
</style>
