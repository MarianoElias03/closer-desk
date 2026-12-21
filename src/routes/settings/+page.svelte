<script>
  import Avatar from '$lib/components/Avatar.svelte';
  import ApiAccess from '$lib/components/ApiAccess.svelte';
  import { page } from '$app/state';
  import { invalidateAll } from '$app/navigation';
  import Icon from '$lib/components/Icon.svelte';
  import AccountCard from '$lib/components/AccountCard.svelte';
  import MeetingSettings from '$lib/components/MeetingSettings.svelte';
  import FormSettings from '$lib/components/FormSettings.svelte';
  import EmailTemplates from '$lib/components/EmailTemplates.svelte';
  import DayPlan from '$lib/components/DayPlan.svelte';
  import NavEditor from '$lib/components/NavEditor.svelte';
  import { NAV, orderNav } from '$lib/nav.js';
  import { toast } from '$lib/toast.svelte.js';
  import { relative } from '$lib/fmt.js';
  import { signOut } from '$lib/signOut.js';
  // business hours, for the Calendar
  let hrs = $state({ ...(page.data.hours || { start: '08:00', end: '20:00' }) });
  async function saveHours(e) {
    e.preventDefault();
    const r = await fetch('/api/settings/hours', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(hrs) }).catch(() => null);
    const j = await r?.json().catch(() => ({}));
    if (r?.ok) toast('Business hours saved');
    else toast(j?.message || 'That did not save. Try again.', 'error');
    await invalidateAll();
  }
  async function saveNotify(patch) {
    const r = await fetch('/api/settings/notify', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) }).catch(() => null);
    if (r?.ok) toast('Saved');
    else toast('That did not save. Try again.', 'error');
    await invalidateAll();
  }

  let { data } = $props();
  let syncing = $state(false);
  async function sync() {
    syncing = true;
    const r = await fetch('/api/sync', { method: 'POST' }).then((r) => r.json()).catch(() => null);
    syncing = false;
    if (!r) return toast('Sync failed. Check the server is running.', 'error');
    if (r.errors?.length) toast(r.errors[0], 'error');
    else toast(`Synced ${r.calendar?.kept ?? 0} calls and ${r.fathom?.recordings ?? 0} recordings`);
    invalidateAll();
  }
  const ls = $derived(data.lastSync);

  // your own Fathom / Tally keys
  let keyInput = $state({ fathom: '', tally: '' });
  let keyBusy = $state('');
  async function saveKey(service, clear = false) {
    keyBusy = service;
    try {
      const r = await fetch('/api/settings/keys', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ service, key: clear ? '' : keyInput[service] }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not save it');
      keyInput[service] = '';
      toast(clear ? 'Key removed' : 'Saved. It is used from the next sync.');
      invalidateAll();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      keyBusy = '';
    }
  }
</script>

<svelte:head><title>Settings · Closer Desk</title></svelte:head>

<header class="top">
  <h1>Settings</h1>
  <button class="btn small" onclick={signOut}><Icon name="logout" size={15} />Sign out</button>
</header>

<!-- your profile (on a phone the sidebar's corner isn't there, so it's here too) -->
<a class="panel autolink" href="/profile">
  <Avatar profile={page.data.user?.profile} size={36} />
  <span class="at"><strong>{page.data.user?.profile?.name || page.data.user?.profile?.username}</strong><span class="muted">Edit your profile: photo or icon, name and bio</span></span>
  <Icon name="right" size={16} />
</a>
<a class="panel autolink" href="/dashboard?tour=1">
  <span class="ai"><Icon name="spark" size={18} /></span>
  <span class="at"><strong>Take the tour</strong><span class="muted">A one-minute look at where everything is</span></span>
  <Icon name="right" size={16} />
</a>
<!-- Automations isn't in the phone's bottom bar, so it's here too -->
<a class="panel autolink" href="/automations">
  <span class="ai"><Icon name="bolt" size={18} /></span>
  <span class="at"><strong>Automations</strong><span class="muted">Emails that go out by themselves: after a booking, before a call, after an outcome</span></span>
  <Icon name="right" size={16} />
</a>
<a class="panel autolink" href="/integrations">
  <span class="ai"><Icon name="layers" size={18} /></span>
  <span class="at"><strong>Integrations</strong><span class="muted">Add Aircall, JustCall, Dialpad, Zoom Phone, Instagram, Google, Fathom and more to your account</span></span>
  <Icon name="right" size={16} />
</a>
{#if page.data.user?.isAdmin}
  <a class="panel autolink" href="/admin">
    <span class="ai"><Icon name="shield" size={18} /></span>
    <span class="at"><strong>Admin</strong><span class="muted">Everyone's accounts, sign-ups and the app-wide numbers (also under Reporting)</span></span>
    <Icon name="right" size={16} />
  </a>
{/if}

<div class="grid">
  <AccountCard username={data.user?.username} email={data.user?.email} pendingEmail={data.user?.pendingEmail} />

  <MeetingSettings />

  <section class="panel" id="hours">
    <h2>Business hours</h2>
    <p class="faint small">When you work. The Calendar can show just these hours, or the whole 24.</p>
    <form class="hrs" onsubmit={saveHours}>
      <label class="field">Start<input type="time" bind:value={hrs.start} required /></label>
      <label class="field">End<input type="time" bind:value={hrs.end} required /></label>
      <button class="btn small primary">Save</button>
    </form>
    <DayPlan />
  </section>

  <section class="panel">
    <h2>Call reviews</h2>
    <label class="nrow">
      <input type="checkbox" checked={data.notify.reviewEmail} onchange={(e) => saveNotify({ reviewEmail: e.currentTarget.checked })} />
      <span>
        <b>Email me when someone reviews my call</b>
        <small class="faint">A teammate or someone with a share link leaves notes or a review. The email says who, not what they wrote. At most one an hour per call.</small>
      </span>
    </label>
    {#if !data.user?.email}
      <p class="faint">Add an email under Account to get these.</p>
    {:else if !data.notify.verified || !data.notify.mailOn}
      <p class="faint">{data.notify.mailOn ? 'Confirm your email under Account to get these.' : "This server can't send email yet, so these are switched off for now."}</p>
    {/if}
  </section>

  <section class="panel" id="sidebar">
    <h2>Sidebar</h2>
    <p class="faint small">Drag to put the tabs in your order, and hide the ones you don't use. On a computer you can also do this with Edit sidebar under the tabs.</p>
    {#key page.data.navLayout}
      <NavEditor
        items={orderNav(NAV.filter((n) => !n.all && (!n.role || page.data.offer?.roles.includes(n.role)) && (!n.inbox || page.data.ig?.configured || page.data.ig?.connected || page.data.phone?.sms)), page.data.navLayout)}
        layout={page.data.navLayout}
      />
    {/key}
  </section>

  <EmailTemplates />

  <FormSettings forms={data.forms} />

  <section class="panel" id="connections">
    <h2>Connections</h2>
    <p class="muted">All integrations, including phone systems and Instagram, are on the <a href="/integrations">Integrations</a> page.</p>
    <ul class="conn">
      <li>
        <span class="st" class:ok={data.connections.calendar}></span>
        <div>
          <strong>Google Calendar</strong>
          <p class="muted">
            {data.connections.calendar
              ? `Connected: ${data.connections.calendars.join(', ')}. Checked every 10 minutes.`
              : !data.keys.googleClient
                ? data.keys.personalCalendar
                  ? "Google isn't set up on this server yet. Add the Google OAuth client to the server's env file (docs/google-verification.md), then connect your account under Email accounts."
                  : "Google isn't set up on this server yet. Ask whoever runs it to add it."
                : 'Connect your Google account under Email accounts and tick calendar access. Its calendar is checked every 10 minutes.'}
          </p>
        </div>
      </li>
      <li>
        <span class="st" class:ok={data.connections.fathom}></span>
        <div>
          <strong>Fathom</strong>
          <p class="muted">
            {data.connections.fathom
              ? `Connected with ${data.keys.fathom ? 'your' : "the server's"} API key. Recordings are linked to calls by meeting link, title or guest email.`
              : 'Not connected. In Fathom go to Settings > API access, make a key and paste it here.'}
          </p>
          <form class="keyrow" onsubmit={(e) => (e.preventDefault(), saveKey('fathom'))}>
            <input type="password" autocomplete="off" placeholder={data.keys.fathom ? 'Paste a new key to replace yours' : 'Fathom API key'} bind:value={keyInput.fathom} />
            <button class="btn small" disabled={!keyInput.fathom || keyBusy === 'fathom'}>Save</button>
            {#if data.keys.fathom}<button type="button" class="btn small ghost" disabled={keyBusy === 'fathom'} onclick={() => saveKey('fathom', true)}>Remove</button>{/if}
          </form>
        </div>
      </li>
      <li>
        <span class="st" class:ok={data.forms.ready}></span>
        <div>
          <strong>Tally</strong>
          <p class="muted">
            {data.forms.ready
              ? `Connected with ${data.keys.tally ? 'your' : "the server's"} API key. Add your pre-call forms below.`
              : 'Not connected. In Tally go to Settings > API keys, make a key and paste it here.'}
          </p>
          <form class="keyrow" onsubmit={(e) => (e.preventDefault(), saveKey('tally'))}>
            <input type="password" autocomplete="off" placeholder={data.keys.tally ? 'Paste a new key to replace yours' : 'Tally API key'} bind:value={keyInput.tally} />
            <button class="btn small" disabled={!keyInput.tally || keyBusy === 'tally'}>Save</button>
            {#if data.keys.tally}<button type="button" class="btn small ghost" disabled={keyBusy === 'tally'} onclick={() => saveKey('tally', true)}>Remove</button>{/if}
          </form>
        </div>
      </li>
    </ul>
    <div class="syncrow">
      <button class="btn primary" onclick={sync} disabled={syncing}><Icon name="refresh" size={16} />{syncing ? 'Syncing' : 'Sync now'}</button>
      {#if ls}
        <span class="muted">Last sync {relative(ls.at)}: {ls.calendar?.kept ?? 0} calls, {ls.fathom?.recordings ?? 0} recordings, {ls.linked} newly linked</span>
      {/if}
    </div>
    {#if ls?.errors?.length}
      <div class="err">{#each ls.errors as e}<p>{e}</p>{/each}</div>
    {/if}
  </section>

  <section class="panel">
    <h2>Which calendar events count as calls</h2>
    <p class="muted">Each offer has its own calendar keywords now. An event becomes a call for <strong>{data.offer.name}</strong> when its title contains one of: <strong>{data.offer.keywords || 'no keywords yet'}</strong>.</p>
    <a class="btn" href="/offers"><Icon name="layers" size={16} />Edit offers and keywords</a>
  </section>

  <section class="panel">
    <h2>What's stored</h2>
    <dl class="counts">
      <div><dt>Sales calls</dt><dd class="score">{data.counts.calls}</dd></div>
      <div><dt>Fathom recordings</dt><dd class="score">{data.counts.recordings}</dd></div>
      <div><dt>Calls with a recording</dt><dd class="score">{data.counts.linked}</dd></div>
      <div><dt>Dialling days</dt><dd class="score">{data.counts.sdrDays}</dd></div>
      <div><dt>Closing days</dt><dd class="score">{data.counts.closeDays}</dd></div>
    </dl>
    <p class="muted small">Totals across every offer.</p>
  </section>

  <ApiAccess />
</div>

<style>
  .hrs {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 10px;
    margin-top: 8px;
  }
  .hrs .field {
    flex: 1;
    min-width: 120px;
  }
  .nrow {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    cursor: pointer;
  }
  .nrow input {
    margin-top: 3px;
  }
  .nrow span {
    display: grid;
    gap: 2px;
  }
  .autolink {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 14px 18px;
    margin-bottom: 16px;
    color: inherit;
    text-decoration: none;
  }
  .autolink:hover {
    box-shadow: 0 0 0 1.5px var(--blue);
  }
  .ai {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--blue) 12%, transparent);
    color: var(--blue);
    flex: none;
  }
  .at {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 2px;
  }
  .at .muted {
    font-size: 13px;
  }
  .top {
    margin-bottom: 22px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .top h1 {
    margin: 0;
  }
  .grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 18px;
    max-width: 820px;
  }
  .panel,
  :global(.settings-card) {
    padding: 22px;
  }
  :global(.settings-card h2) {
    margin-bottom: 12px;
  }
  h2 {
    margin-bottom: 12px;
  }
  .keyrow {
    display: flex;
    gap: 6px;
    margin-top: 8px;
    flex-wrap: wrap;
  }
  .keyrow input {
    flex: 1 1 200px;
    min-width: 0;
    height: 34px;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    font: inherit;
    background: var(--raised, #fff);
  }
  .conn {
    list-style: none;
    padding: 0;
    margin: 0 0 18px;
    display: grid;
    gap: 14px;
  }
  .conn li {
    display: flex;
    gap: 12px;
  }
  .conn p {
    margin: 2px 0 0;
    font-size: 14px;
  }
  .st {
    flex: none;
    width: 12px;
    height: 12px;
    margin-top: 5px;
    border-radius: 50%;
    background: var(--red);
    box-shadow: 0 0 0 4px var(--red-soft);
  }
  .st.ok {
    background: var(--green);
    box-shadow: 0 0 0 4px var(--green-soft);
  }
  .syncrow {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    font-size: 13.5px;
  }
  .err {
    margin-top: 14px;
    padding: 10px 14px;
    border-radius: 10px;
    background: var(--red-soft);
    font-size: 13.5px;
  }
  .err p {
    margin: 0;
  }
  .kw {
    display: flex;
    gap: 10px;
    align-items: end;
  }
  .kw .field {
    flex: 1;
  }
  .counts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
    gap: 14px;
    margin: 0 0 12px;
  }
  /* a label that wraps to two lines doesn't push its number out of line with the others */
  .counts > div {
    display: flex;
    flex-direction: column;
  }
  .counts dd {
    margin-top: auto !important;
  }
  .counts dt {
    font-size: 12.5px;
    color: var(--ink-2);
    font-weight: 600;
  }
  .counts dd {
    margin: 6px 0 0;
    padding-top: 6px;
    font-size: 28px;
  }
  .small {
    font-size: 13px;
  }
  @media (max-width: 700px) {
    .counts {
      grid-template-columns: repeat(2, 1fr);
    }
    .kw {
      flex-direction: column;
      align-items: stretch;
    }
  }
</style>
