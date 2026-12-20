<script>
  import { dictate } from '$lib/dictate.js';
  import { ask } from '$lib/confirm.svelte.js';
  import { slide } from 'svelte/transition';
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import Icon from './Icon.svelte';
  import { ENTRY_TYPES, entryType, entryLabel, CHANNELS, channelOf, whenLabel, wallClock, sinceLabel, reasonOptions, calendarNote, typesFor, DM_KEYS } from '$lib/leads.js';
  import { toast } from '$lib/toast.svelte.js';
  import RecordingPlayer from './RecordingPlayer.svelte';
  import OutcomeForm from './OutcomeForm.svelte';
  import { wallIso } from '$lib/time.js';
  import { addDays } from '$lib/time.js';

  // transcripts: the server can make transcripts of recordings
  let { lead, tz, today, reasons = {}, mode = 'sdr', transcripts = false } = $props();

  // ---- a recording on a call in the history: picked when adding the call, or attached later ----
  let newFile = $state(null); // picked in the Add form
  let upPct = $state(null); // upload progress
  let upFor = $state(null); // the entry it's going on
  let openRec = $state([]); // entries whose player is showing
  function upload(dialId, file) {
    return new Promise((resolve) => {
      upFor = dialId;
      upPct = 0;
      const x = new XMLHttpRequest();
      x.open('POST', `/api/leads/${lead.id}/dials/${dialId}/files`);
      x.setRequestHeader('x-file-name', encodeURIComponent(file.name));
      x.setRequestHeader('content-type', file.type || 'application/octet-stream');
      x.upload.onprogress = (e) => e.lengthComputable && (upPct = Math.round((e.loaded / e.total) * 100));
      x.onload = () => {
        let j = {};
        try {
          j = JSON.parse(x.responseText);
        } catch {}
        upPct = upFor = null;
        if (x.status >= 300) toast(j.message || (x.status === 413 ? 'That file is too big' : 'Could not upload the recording'), 'error');
        else {
          toast(j.note ? `Recording added, but no transcript: ${j.note}` : 'Recording added', j.note ? 'error' : undefined);
          if (!openRec.includes(dialId)) openRec = [...openRec, dialId];
        }
        resolve(x.status < 300);
      };
      x.onerror = () => {
        upPct = upFor = null;
        toast('The upload stopped. Check your connection and try again.', 'error');
        resolve(false);
      };
      x.send(file);
    });
  }
  function pickFor(dialId) {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = 'audio/*,video/*,.m4a,.mp3,.wav,.mp4,.mov,.amr,.ogg';
    i.onchange = async () => {
      const f = i.files?.[0];
      if (f && (await upload(dialId, f))) await invalidateAll();
    };
    i.click();
  }
  async function transcribe(f) {
    const r = await fetch(f.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'transcribe' }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.message || 'Could not start the transcript', 'error');
    invalidateAll();
  }
  async function dropRec(f) {
    if (!(await ask(`Delete the recording ${f.name}?`))) return;
    const r = await fetch(f.url, { method: 'DELETE' });
    if (!r.ok) return toast('Could not delete it', 'error');
    toast('Recording deleted');
    invalidateAll();
  }
  // while a transcript is being made, check back now and then
  const waiting = $derived(lead.dials.some((d) => d.files?.some((f) => ['queued', 'working'].includes(f.transcript.status))));
  $effect(() => {
    if (!waiting) return;
    const t = setInterval(() => invalidateAll(), 8000);
    return () => clearInterval(t);
  });
  const listId = `reasons-${Math.random().toString(36).slice(2, 8)}`;

  // newest first; sheet history with no date goes last
  let show = $state('');
  const all = $derived([...lead.dials].reverse());
  // updates: edits, PDFs, invites, calendar changes. They sit among the contacts by time.
  const acts = $derived([...(lead.activity || [])].reverse().map((a) => ({ ...a, act: true })));
  const merged = $derived(
    [...all.filter((d) => d.date), ...acts].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).concat(all.filter((d) => !d.date))
  );
  const entries = $derived(show === 'updates' ? acts : show ? all.filter((d) => d.channel === show) : merged);
  const byChannel = $derived(Object.fromEntries(CHANNELS.map((c) => [c.key, all.filter((d) => d.channel === c.key).length])));
  const ACT_ICON = { note: 'chat', callrec: 'handshake', edit: 'edit', notes: 'edit', details: 'edit', created: 'plus', import: 'upload', precall: 'dollar', pdf: 'upload', 'pdf-view': 'external', mail: 'mail', call: 'video', calendar: 'calendar', score: 'chart', payment: 'dollar' };
  const actLong = (a) => a.detail && (a.detail.length > 160 || a.detail.split('\n').length > 3);
  const outcome = entryType;
  // only calls you made can go in the Dialling numbers, and DM outcomes in the DM Setting numbers
  const countable = (f) => (f.channel === 'dm' ? DM_KEYS.includes(f.outcome) : f.channel === 'call' && !!f.outcome && !DM_KEYS.filter((k) => k !== 'booked').includes(f.outcome) && f.outcome !== 'inbound');
  const board = (f) => (f.channel === 'dm' ? 'DM Setting' : 'Dialling');
  const whyNot = (f) =>
    f.channel === 'sms' || f.channel === 'email'
      ? `${channelOf(f.channel).plural} don't count on Dialling, but still show as contact`
      : f.outcome === 'inbound'
        ? "Inbound calls don't count on Dialling"
        : `Notes don't count on ${board(f)}`;

  let adding = $state(false);
  let draft = $state(blankDraft());
  let editing = $state(null);
  let form = $state({});
  let busy = $state(false);

  function blankDraft(channel = mode === 'dm' ? 'dm' : 'call') {
    const now = wallClock(new Date().toISOString(), tz);
    return { ...now, channel, outcome: channel === 'call' && mode === 'sdr' ? 'no_answer' : channel === 'dm' ? 'contacted' : '', reason: '', subject: '', note: '', counted: false, followUp: addDays(now.date, 1), followUpTime: '' };
  }
  // they rang you: open the form already set to an inbound call at the current time
  function inbound() {
    draft = { ...blankDraft(), outcome: 'inbound' };
    adding = true;
  }

  async function send(path, method, body, msg) {
    busy = true;
    try {
      const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not save');
      // (no message when a recording upload follows: it says so itself)
      if (msg != null || j.calendar?.error) toast((msg ?? 'Entry updated') + calendarNote(j.calendar), j.calendar?.error ? 'error' : undefined);
      await invalidateAll();
      return true;
    } catch (e) {
      toast(e.message, 'error');
      return false;
    } finally {
      busy = false;
    }
  }

  // Closed from the history form: it goes on the lead's call (made for that day and time if they
  // have none), with the package and cash, so it counts on Closing
  const closeCall = $derived({ id: lead.call?.id || '', offerId: lead.offerId ?? page.data.offer?.id, outcome: 'pending', prospect: lead.contact || lead.business || 'Lead', subOutcome: '', service: '', cash: 0 });
  // src: the form it came from (the Add form, or an entry being edited, which it then replaces)
  async function saveClose(body, src = draft, replaces = null) {
    const at = src.date ? wallIso(src.date, src.time || '12:00', tz) : null;
    const r = await fetch(`/api/leads/${lead.id}/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, note: src.note, at, replaces }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || 'Could not log the close');
    if (replaces != null) editing = null;
    else {
      adding = false;
      draft = blankDraft();
    }
    await invalidateAll();
    return true;
  }
  async function add(e) {
    e.preventDefault();
    const body = { ...draft, counted: countable(draft) && draft.counted };
    const what = draft.outcome === 'inbound' ? `${entryLabel('inbound', draft.channel)}, added` : `${channelOf(draft.channel).label} added to their history`;
    const file = draft.channel === 'call' ? newFile : null;
    busy = true;
    try {
      const before = new Set(lead.dials.map((d) => d.id));
      const r = await fetch(`/api/leads/${lead.id}/history`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not save');
      toast(what + calendarNote(j.calendar), j.calendar?.error ? 'error' : undefined);
      // the recording goes on the entry just made (the form stays up with its progress meanwhile)
      const made = (j.lead?.dials || []).filter((d) => !before.has(d.id)).at(-1);
      if (file && made) await upload(made.id, file);
      adding = false;
      draft = blankDraft();
      newFile = null;
      await invalidateAll();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }
  function startEdit(d) {
    editing = d.id;
    newFile = null;
    const w = d.date ? wallClock(d.at, tz) : { date: today, time: '' };
    // old entries saved without a reason can still be edited; changing the outcome needs one
    form = { ...w, was: d.reason ? null : d.outcome || '', channel: d.channel, outcome: d.outcome || '', reason: d.reason, subject: d.subject, note: d.note, counted: d.counted };
  }
  async function save(e, d) {
    e.preventDefault();
    const body = { ...form, counted: countable(form) && form.counted };
    // a recording picked while editing goes on this entry once it's saved
    const file = form.channel === 'call' ? newFile : null;
    busy = !!file;
    try {
      if (!(await send(`/api/leads/${lead.id}/dials/${d.id}`, 'PATCH', body, file ? null : 'Entry updated'))) return;
      if (file && (await upload(d.id, file))) await invalidateAll();
      newFile = null;
      editing = null;
    } finally {
      busy = false;
    }
  }
  // the note box grows with what you type (field-sizing where the browser has it, this otherwise)
  function grow(el) {
    const fit = () => {
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight + 2, window.innerHeight * 0.6) + 'px';
    };
    queueMicrotask(fit);
    el.addEventListener('input', fit);
    return { destroy: () => el.removeEventListener('input', fit) };
  }
  // long notes and email bodies start folded
  let unfolded = $state([]);
  const long = (d) => d.note.length > 260 || d.note.split('\n').length > 4;
  const flip = (id) => (unfolded = unfolded.includes(id) ? unfolded.filter((x) => x !== id) : [...unfolded, id]);

  async function remove(d) {
    const what = d.outcome ? (outcome(d.outcome)?.label || 'entry').toLowerCase() : `${channelOf(d.channel).label.toLowerCase()} note`;
    if (!(await ask(d.counted ? `Delete this ${what}? It comes off that day's ${d.channel === 'dm' ? 'DM Setting' : 'Dialling'} numbers.` : `Delete this ${what} from their history?`))) return;
    send(`/api/leads/${lead.id}/dials/${d.id}`, 'DELETE', null, 'Entry removed');
  }
</script>

{#snippet fields(f, label, cancel)}
  <div class="chan" role="radiogroup" aria-label="How it happened">
    {#each CHANNELS as c}
      <button type="button" role="radio" aria-checked={f.channel === c.key} class:on={f.channel === c.key} onclick={() => ((f.channel = c.key), typesFor(c.key).some((o) => o.key === f.outcome) || (f.outcome = ''))}>
        <Icon name={c.icon} size={14} />{c.label}
      </button>
    {/each}
  </div>
  <label class="field">Date<input type="date" bind:value={f.date} max={today} required /></label>
  <label class="field">Time<input type="time" bind:value={f.time} /></label>
  <label class="field">What happened
    <select bind:value={f.outcome}>
      {#each typesFor(f.channel) as o}<option value={o.key}>{entryLabel(o.key, f.channel)}</option>{/each}
      {#if f.channel !== 'dm'}<option value="closed">Closed</option>{/if}
      <option value="">{f.channel === 'call' ? 'Other (note only)' : entryLabel('', f.channel)}</option>
    </select>
  </label>
  {#if f.outcome && f.outcome !== 'closed'}
    <label class="field wide">Reason
      <input required={f.outcome !== (f.was ?? null)} bind:value={f.reason} list="{listId}-{f.outcome}" placeholder={reasonOptions(f.outcome, reasons).slice(0, 3).join(', ') || 'More detail'} maxlength="80" />
      <datalist id="{listId}-{f.outcome}">{#each reasonOptions(f.outcome, reasons) as r}<option value={r}></option>{/each}</datalist>
    </label>
  {/if}
  {#if f.outcome === 'callback' && 'followUp' in f}
    <label class="field">Call back on<input type="date" bind:value={f.followUp} min={today} required /></label>
    <label class="field">At<input type="time" bind:value={f.followUpTime} required title="Goes on your calendar as a 15-minute slot" /></label>
  {/if}
  {#if f.channel === 'email'}
    <label class="field wide">Subject<input bind:value={f.subject} placeholder="Subject line" /></label>
  {/if}
  <label class="field wide">{f.channel === 'email' ? 'Email' : 'Note'}
    <textarea
      use:grow
      rows="2"
      use:dictate bind:value={f.note}
      placeholder={f.channel === 'call' ? 'Who you spoke to, what they said, when to call back' : f.channel === 'sms' ? 'The text you sent or got' : 'The body of the email'}
    ></textarea>
  </label>
  {#if f.outcome === 'closed'}
    <p class="field wide faint small">Pick why, the package and the cash below. It counts on Closing like any other close, on {f.date === today ? 'today' : f.date}.{#if label !== 'Add'}&nbsp;This entry becomes the close{lead.dials.find((x) => x.id === editing)?.files?.length ? ', and its recording goes with it' : ''}.{/if}</p>
  {:else}
  {#if f.channel === 'call' && (label === 'Add' || !lead.dials.find((x) => x.id === editing)?.files?.length)}
    <label class="field wide">{label === 'Add' ? 'Call recording (optional)' : 'Add a call recording'}
      <input type="file" accept="audio/*,video/*,.m4a,.mp3,.wav,.mp4,.mov,.amr,.ogg" onchange={(e) => (newFile = e.currentTarget.files?.[0] || null)} />
      <span class="faint hint">It plays on this entry{transcripts ? ', with a transcript' : ''}. MP3, M4A, WAV, MP4 and more, up to 2 GB.</span>
    </label>
  {/if}
  {#if countable(f)}
    <label class="check"><input type="checkbox" bind:checked={f.counted} />Count it on {board(f)} for that day</label>
  {:else}
    <span class="check faint">{whyNot(f)}</span>
  {/if}
  <div class="btns">
    <button type="button" class="btn small ghost" onclick={cancel}>Cancel</button>
    <button class="btn small primary" disabled={busy}><Icon name="check" size={14} />{busy && upPct != null ? `Uploading the recording, ${upPct}%` : label}</button>
  </div>
  {/if}
{/snippet}

<div class="hist">
  <div class="top">
    <span class="k">History</span>
    {#if lead.lastContactAt}
      <span class="last">Last contacted <strong>{sinceLabel(lead.lastContactAt, today, tz)}</strong>, {whenLabel(lead.lastContactAt, tz)}</span>
    {:else}
      <span class="last faint">No contact with a date yet</span>
    {/if}
    {#if mode !== 'dm'}<button class="btn small" onclick={inbound}><Icon name="phone" size={14} />They called in</button>{/if}
    <button class="btn small" onclick={() => ((draft = blankDraft()), (adding = !adding))} aria-expanded={adding}><Icon name="plus" size={14} />Add contact</button>
  </div>

  {#if adding}
    <form class="entry-form" transition:slide={{ duration: 180 }} onsubmit={add}>
      {@render fields(draft, 'Add', () => (adding = false))}
    </form>
    {#if draft.outcome === 'closed'}
      <!-- the close itself: why, the package and the cash (the same as Closed on the outcome pad) -->
      <div class="closebox">
        {#key draft.date}<OutcomeForm call={closeCall} outcome="closed" {tz} onsave={saveClose} oncancel={() => (draft.outcome = '')} />{/key}
      </div>
    {/if}
  {/if}

  {#if merged.length && Object.values(byChannel).filter(Boolean).length + (acts.length ? 1 : 0) > 1}
    <div class="filter" role="tablist" aria-label="Show contacts by">
      <button role="tab" aria-selected={!show} class:on={!show} onclick={() => (show = '')}>All<span class="n">{merged.length}</span></button>
      {#each CHANNELS.filter((c) => byChannel[c.key]) as c}
        <button role="tab" aria-selected={show === c.key} class:on={show === c.key} onclick={() => (show = c.key)}>
          <Icon name={c.icon} size={13} />{c.plural}<span class="n">{byChannel[c.key]}</span>
        </button>
      {/each}
      {#if acts.length}
        <button role="tab" aria-selected={show === 'updates'} class:on={show === 'updates'} onclick={() => (show = 'updates')}>
          <Icon name="edit" size={13} />Updates<span class="n">{acts.length}</span>
        </button>
      {/if}
    </div>
  {/if}

  {#if entries.length}
    <ol class="timeline">
      {#each entries as d (d.act ? `a${d.id}` : d.id)}
        {@const o = d.act ? null : outcome(d.outcome)}
        <li class="t-{o?.tone || 'none'}" class:act={d.act}>
          <i class="dot"></i>
          {#if d.act}
            <div class="what">
              <span class="when"><Icon name={ACT_ICON[d.kind] || 'edit'} size={12} />{d.kind === 'note' ? 'Note' : d.kind === 'callrec' ? 'Call' : 'Update'}, {whenLabel(d.at, tz)}{d.actor ? `, by ${d.actor}` : ''}</span>
              <span class="act-text" class:strong={d.kind === 'note' || d.kind === 'callrec'}>{d.text}{#if d.href}&nbsp;<a class="open-call" href={d.href}>Open call</a>{/if}</span>
              {#if d.detail && ['notes', 'note', 'callrec'].includes(d.kind)}
                <div class="body" class:folded={actLong(d) && !unfolded.includes(`a${d.id}`)}>{d.detail}</div>
                {#if actLong(d)}<button class="more" onclick={() => flip(`a${d.id}`)}>{unfolded.includes(`a${d.id}`) ? 'Show less' : 'Show all'}</button>{/if}
              {/if}
            </div>
          {:else if editing === d.id}
            <form class="entry-form" onsubmit={(e) => save(e, d)}>
              {@render fields(form, 'Save', () => (editing = null))}
            </form>
            {#if form.outcome === 'closed'}
              <div class="closebox">
                {#key form.date}<OutcomeForm call={closeCall} outcome="closed" {tz} onsave={(b) => saveClose(b, form, d.id)} oncancel={() => (form.outcome = form.was ?? '')} />{/key}
              </div>
            {/if}
          {:else}
            <div class="what">
              <span class="when"><Icon name={channelOf(d.channel).icon} size={12} />{channelOf(d.channel).label}, {d.date ? whenLabel(d.at, tz) : 'date not recorded'}</span>
              <span>
                <strong class:optout={d.label === 'Opted out'}>{d.label && d.date ? d.label : entryLabel(d.outcome, d.channel)}</strong>{#if d.reason}<span class="rsn">{d.reason}</span>{/if}{#if d.label && !d.date}<span class="faint">, from your sheet ({d.label})</span>{/if}
              </span>
              {#if d.subject}<span class="subj">{d.subject}</span>{/if}
              {#if d.note}
                <div class="body" class:email={d.channel === 'email'} class:folded={long(d) && !unfolded.includes(d.id)}>{d.note}</div>
                {#if long(d)}
                  <button class="more" onclick={() => flip(d.id)}>
                    {unfolded.includes(d.id) ? 'Show less' : d.channel === 'email' ? 'Show full email' : 'Show all'}
                  </button>
                {/if}
              {/if}
              {#if d.counted}<span class="tag faint">in {d.channel === 'dm' ? 'DM Setting' : 'Dialling'} numbers</span>{/if}
              {#if d.channel === 'call' && d.date}
                {#each d.files || [] as f (f.id)}
                  <div class="rec">
                    <button class="btn small" onclick={() => (openRec = openRec.includes(d.id) ? openRec.filter((x) => x !== d.id) : [...openRec, d.id])}>
                      <Icon name="record" size={14} />{openRec.includes(d.id) ? 'Hide recording' : 'Play recording'}
                    </button>
                    <button class="btn small ghost recdel" onclick={() => dropRec(f)} title="Delete this recording"><Icon name="trash" size={14} />Delete</button>
                  </div>
                  {#if openRec.includes(d.id)}
                    <div class="player" transition:slide={{ duration: 160 }}><RecordingPlayer {f} {transcripts} ontranscribe={() => transcribe(f)} /></div>
                  {/if}
                {/each}
                <a class="btn small ghost openpage" href="/leads/{lead.id}/calls/{d.id}"><Icon name="external" size={13} />Open call page</a>
                {#if upFor === d.id}
                  <span class="faint small">Uploading the recording, {upPct}%</span>
                {:else if !d.files?.length && 'files' in d}
                  <button class="btn small ghost addrec" onclick={() => pickFor(d.id)}><Icon name="upload" size={13} />Add recording</button>
                {/if}
              {/if}
            </div>
            <div class="row-btns">
              <button class="ico" onclick={() => startEdit(d)} aria-label="Edit this entry"><Icon name="edit" size={14} /></button>
              <button class="btn small ghost danger delbtn" onclick={() => remove(d)} aria-label="Delete this entry"><Icon name="trash" size={14} />Delete</button>
            </div>
          {/if}
        </li>
      {/each}
    </ol>
  {:else if merged.length}
    <p class="faint small">No {show === 'updates' ? 'updates' : channelOf(show).plural.toLowerCase()} with this lead yet.</p>
  {:else}
    <p class="faint small">Nothing yet. Dials from the dialler land here with their date and time.</p>
  {/if}
</div>

<style>
  .hist {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    /* the form below fits the space it's in (a side panel is narrow even on a big screen) */
    container-type: inline-size;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 14px;
  }
  .k {
    font-size: 11.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--ink-3);
  }
  .last {
    font-size: 13.5px;
    margin-right: auto;
  }
  .small {
    font-size: 13px;
    margin: 0;
  }
  .entry-form {
    display: grid;
    grid-template-columns: 150px 120px 180px 1fr;
    gap: 10px;
    align-items: end;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--surface);
    border: 1px solid var(--line-2);
    width: 100%;
  }
  .chan,
  .filter {
    grid-column: 1 / -1;
    display: inline-flex;
    justify-self: start;
    flex-wrap: wrap;
    gap: 4px;
    padding: 3px;
    border-radius: 10px;
    background: var(--iron-soft);
  }
  .chan button,
  .filter button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 12px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    font-weight: 600;
    font-size: 13px;
    color: var(--ink-2);
  }
  .chan button.on,
  .filter button.on {
    background: var(--raised);
    color: var(--ink);
    box-shadow: var(--shadow);
  }
  .filter .n {
    font-size: 11.5px;
    color: var(--ink-3);
  }
  .when {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .entry-form .field.wide {
    grid-column: 1 / -1;
  }
  .entry-form .field textarea,
  .entry-form .field input {
    width: 100%;
    min-width: 0;
  }
  textarea {
    resize: vertical;
    min-height: 60px;
    max-height: 60vh;
    field-sizing: content;
    line-height: 1.45;
  }
  .rsn {
    display: inline-block;
    margin-left: 8px;
    padding: 1px 9px;
    border-radius: 999px;
    background: var(--tone-soft, var(--iron-soft));
    border: 1px solid color-mix(in srgb, var(--tone, var(--line)) 40%, transparent);
    font-size: 12px;
    font-weight: 600;
    color: var(--ink);
    vertical-align: 1px;
  }
  .optout {
    color: var(--red);
  }
  .subj {
    font-weight: 700;
    color: var(--ink);
    margin-top: 2px;
  }
  .body {
    margin-top: 4px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--ink-2);
    font-size: 13.5px;
    line-height: 1.5;
  }
  .body.email {
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--surface);
    border: 1px solid var(--line-2);
  }
  .body.folded {
    max-height: 6.2em;
    overflow: hidden;
    mask-image: linear-gradient(to bottom, #000 55%, transparent);
  }
  .more {
    justify-self: start;
    border: 0;
    background: transparent;
    padding: 2px 0;
    font-size: 12.5px;
    font-weight: 700;
    color: var(--blue);
  }
  .field select {
    height: 40px;
  }
  .check {
    grid-column: 1 / 4;
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 13.5px;
  }
  .btns {
    display: flex;
    gap: 8px;
    justify-content: end;
  }
  .timeline {
    list-style: none;
    margin: 0;
    padding: 0 0 0 6px;
    display: grid;
  }
  .timeline li {
    position: relative;
    display: flex;
    gap: 12px;
    align-items: start;
    padding: 8px 0 8px 20px;
    border: 0;
    background: transparent;
    border-left: 2px solid var(--line-2);
    border-radius: 0;
  }
  .timeline li:last-child {
    border-left-color: transparent;
  }
  .dot {
    position: absolute;
    left: -6px;
    top: 12px;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--tone);
    box-shadow: 0 0 0 3px var(--raised);
  }
  .act .dot {
    background: var(--line);
    width: 8px;
    height: 8px;
    left: -5px;
    top: 13px;
  }
  .rec {
    display: flex;
    gap: 6px;
    margin-top: 6px;
  }
  .recdel {
    color: var(--red);
  }
  .addrec {
    justify-self: start;
    margin-top: 4px;
  }
  .player {
    margin-top: 8px;
  }
  .act-text.strong {
    color: var(--ink);
    font-weight: 600;
  }
  .open-call {
    font-weight: 600;
    font-size: 12.5px;
  }
  .act-text {
    color: var(--ink-2);
  }
  .what {
    display: grid;
    gap: 1px;
    font-size: 13.5px;
    flex: 1;
    min-width: 0;
  }
  .when {
    font-size: 12px;
    color: var(--ink-3);
    font-weight: 600;
  }
  .tag {
    font-size: 11.5px;
  }
  .row-btns {
    display: flex;
    gap: 2px;
    align-items: center;
  }
  .delbtn {
    gap: 5px;
    display: inline-flex;
    align-items: center;
  }
  .ico {
    border: 0;
    background: transparent;
    color: var(--ink-3);
    padding: 5px;
    border-radius: 7px;
  }
  .ico:hover {
    color: var(--ink);
    background: var(--iron-soft);
  }
  .ico.del:hover {
    color: var(--red);
    background: var(--red-soft);
  }
  .closebox {
    padding: 12px 14px;
    border-radius: 12px;
    border: 1.5px solid var(--green);
    background: var(--surface);
  }
  @container (max-width: 640px) {
    .entry-form {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
    .field.wide,
    .check {
      grid-column: 1 / -1;
    }
  }
</style>
