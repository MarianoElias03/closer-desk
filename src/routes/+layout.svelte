<script>
  import '../app.css';
  import { page, navigating } from '$app/state';
  import { invalidateAll } from '$app/navigation';
  import Icon from '$lib/components/Icon.svelte';
  import Toasts from '$lib/components/Toasts.svelte';
  import TaskAlerts from '$lib/components/TaskAlerts.svelte';
  import NavEditor from '$lib/components/NavEditor.svelte';
  import { NAV, orderNav, DEFAULT_HIDDEN } from '$lib/nav.js';
  import { taskState } from '$lib/tasks.svelte.js';
  import CallPicker from '$lib/components/CallPicker.svelte';
  import LeadPanel from '$lib/components/LeadPanel.svelte';
  import Tour from '$lib/components/Tour.svelte';
  import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
  import Avatar from '$lib/components/Avatar.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { relative } from '$lib/fmt.js';
  import OfferSwitcher from '$lib/components/OfferSwitcher.svelte';
  import WorkTimer from '$lib/components/WorkTimer.svelte';
  import Dialer from '$lib/components/Dialer.svelte';

  let { data, children } = $props();
  let syncing = $state(false);

  // Inside an offer: only the tabs for the roles picked on it (no Overall). On "All offers" (the
  // Overall page): just Overall, since every other tab belongs to one offer.
  const allOffers = $derived(page.url.pathname.startsWith('/overall'));
  const isAdmin = $derived(!!data.user?.isAdmin);
  const REPORTS = [
    { href: '/reporting/dialling', label: 'Dialling', icon: 'phone', role: 'sdr' },
    { href: '/reporting/closing', label: 'Closing', icon: 'handshake', role: 'closing' },
    { href: '/reporting/bookings', label: 'Bookings', icon: 'split', role: 'closing' },
    { href: '/reporting/flow', label: 'Closer flow', icon: 'layers', role: 'closing' },
    // calls someone else reviewed (always there once there's feedback, whatever the offer's roles)
    { href: '/reporting/feedback', label: 'Feedback', icon: 'chat', role: 'closing', feedback: true },
    // Meta ad spend against sales (once Instagram is connected with Unified login)
    { href: '/reporting/ads', label: 'Ads', icon: 'bolt', ads: true },
    // the app-wide numbers, for admin accounts only
    { href: '/admin', label: 'Admin', icon: 'shield', admin: true }
  ];
  const reports = $derived(REPORTS.filter((r) => (r.admin ? isAdmin : r.ads ? !!data.adsOn : data.offer?.roles.includes(r.role) || (r.feedback && (data.feedbackNew || page.url.pathname.startsWith('/reporting/feedback'))))));
  // the Reporting bubble: pre-call forms to look at (where Bookings shows) plus calls with new feedback
  const formsShown = $derived(reports.some((r) => r.href === '/reporting/bookings') ? data.formsNew || 0 : 0);
  const reportsNew = $derived(formsShown + (data.feedbackNew || 0));
  const reportsNewTitle = $derived(
    [formsShown && `${formsShown} pre-call form${formsShown === 1 ? '' : 's'} to review`, data.feedbackNew && `${data.feedbackNew} call${data.feedbackNew === 1 ? '' : 's'} with new feedback`].filter(Boolean).join(', ')
  );
  const inboxNew = $derived((data.ig?.unread || 0) + (data.smsUnread || 0));
  const inReports = $derived(reports.some((r) => page.url.pathname.startsWith(r.href)));
  // on a phone the report tabs scroll sideways: keep the one you're on in view
  $effect(() => {
    page.url.pathname;
    queueMicrotask(() => document.querySelector('.rtabs a.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }));
  });
  // every tab this offer can have, in your order (Edit sidebar); then without the ones you've hidden
  const navAll = $derived.by(() => {
    const list = (allOffers ? NAV.filter((n) => n.all) : NAV.filter((n) => !n.all && (!n.role || data.offer?.roles.includes(n.role)) && (!n.reports || reports.length))).filter(
      (n) => (!n.admin || isAdmin) && (!n.inbox || data.ig?.configured || data.ig?.connected || data.phone?.sms)
    );
    return orderNav(list, data.navLayout);
  });
  const nav = $derived(allOffers ? navAll : navAll.filter((n) => !(data.navLayout?.hidden || DEFAULT_HIDDEN).includes(n.href) || active(n.href)));
  let editingNav = $state(false);
  // an admin looking at someone else's account ("view as" from the admin console)
  async function stopViewAs() {
    await fetch('/api/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'stop-view-as' }) });
    location.href = '/admin';
  }

  const active = (href) => (href === '/reporting' ? inReports : href === '/dashboard' || href === '/overall' ? page.url.pathname === href : page.url.pathname.startsWith(href));

  // Each tab remembers where you were in it (e.g. the lead you had open, with its list filters),
  // so leaving for Today and coming back lands you there again. Clicking the tab you're already
  // in goes to its start. Kept per offer, for this browser tab only.
  let lastIn = $state({});
  const navKey = (href) => `closer.nav.${data?.offer?.id}.${href}`;
  $effect(() => {
    const here = page.url.pathname + page.url.search;
    const n = NAV.find((x) => active(x.href));
    if (!n || page.status >= 400) return;
    // write without reading lastIn, so this effect doesn't re-run itself
    const keys = [navKey(n.href), ...(n.href === '/reporting' ? [navKey(reports.find((r) => page.url.pathname.startsWith(r.href)).href)] : [])];
    for (const k of keys) {
      lastIn[k] = here;
      try {
        sessionStorage.setItem(k, here);
      } catch {}
    }
  });
  function hrefFor(n) {
    // Reporting opens the report you last had open (else the first this offer has)
    if (n.href === '/reporting') {
      // new feedback on your calls: straight to it
      if (data.feedbackNew && !inReports) return '/reporting/feedback';
      let saved = lastIn[navKey('/reporting')];
      if (!saved) {
        try {
          saved = sessionStorage.getItem(navKey('/reporting'));
        } catch {}
      }
      return saved && reports.some((r) => saved.startsWith(r.href)) ? saved : reports[0]?.href || '/dashboard';
    }
    if (n.href === '/dashboard' || active(n.href)) return n.href;
    let saved = lastIn[navKey(n.href)];
    if (!saved) {
      try {
        saved = sessionStorage.getItem(navKey(n.href));
      } catch {}
    }
    return saved && saved.startsWith(n.href) ? saved : n.href;
  }

  // Another tab switched offer: reload this one so it never writes into the wrong offer.
  // Only when the saved offer changes (another tab switched it), not just because it differs: a saved
  // offer that no longer exists here would otherwise refresh the page every time the window got focus,
  // which reset whatever you were doing (like a recording part way through).
  const offerCookie = () => Number(document.cookie.match(/(?:^|; )offer=(\d+)/)?.[1]) || null;
  let seenCookie;
  function checkOffer() {
    if (document.visibilityState === 'hidden') return;
    const id = offerCookie();
    if (seenCookie === undefined) seenCookie = id;
    if (id === seenCookie) return;
    seenCookie = id;
    if (id && id !== data.offer?.id) invalidateAll();
  }
  $effect(() => {
    data.offer?.id;
    seenCookie = offerCookie(); // what this page was drawn with
  });

  async function sync() {
    syncing = true;
    try {
      const r = await fetch('/api/sync', { method: 'POST' }).then((r) => r.json());
      if (r.errors?.length) toast(r.errors[0], 'error');
      else toast(`Synced ${r.calendar?.kept ?? 0} calls and ${r.fathom?.recordings ?? 0} recordings`);
      await invalidateAll();
    } catch {
      toast('Sync failed. Check the server is running.', 'error');
    } finally {
      syncing = false;
    }
  }
</script>

<svelte:window onfocus={checkOffer} />
<svelte:document onvisibilitychange={checkOffer} />

{#if page.url.pathname === '/' || /^\/(login|verify|reset|terms|privacy|join|docs|changelog|welcome|offers\/join|delete-account)(\/.*)?$/.test(page.url.pathname) || !data.offer}
  {@render children()}
{:else}
<div class="shell">
  <aside class="rail">
    <a class="brand" href="/dashboard" aria-label="Closer Desk home">
      <span class="mark" aria-hidden="true"><i class="t-red"></i><i class="t-blue"></i><i class="t-yellow"></i><i class="t-green"></i></span>
      <span class="name">Closer Desk<small>Sales tracker</small></span>
    </a>
    <div class="offer"><OfferSwitcher offer={data.offer} offers={data.offers} /></div>
    <nav class:hide={editingNav}>
      {#each nav as n}
        <a href={hrefFor(n)} class:active={active(n.href)} class:desk={n.desktop || (n.inbox && !data.ig?.connected && !data.phone?.sms)} aria-current={active(n.href) ? 'page' : undefined}>
          <Icon name={n.icon} size={19} />
          <span class="lbl">{n.label}</span>{#if n.short}<span class="lbl-s">{n.short}</span>{/if}
          {#if n.inbox && inboxNew}<span class="nbadge" title="{inboxNew} unread conversation{inboxNew === 1 ? '' : 's'}">{inboxNew}</span>{/if}
          {#if n.href === '/teams' && data.teamsNew}<span class="nbadge" title="{data.teamsNew} new on your teams' timelines">{data.teamsNew}</span>{/if}
          {#if n.href === '/reporting' && reportsNew}<span class="nbadge" title={reportsNewTitle}>{reportsNew}</span>{/if}
          {#if n.href === '/tasks' && taskState.due.length}<span class="nbadge" title="{taskState.due.length} due">{taskState.due.length}</span>{/if}
        </a>
      {/each}
    </nav>
    {#if !allOffers}
      {#if editingNav}
        <div class="navedit"><NavEditor items={navAll} layout={data.navLayout} ondone={() => (editingNav = false)} compact /></div>
      {:else}
        <button class="editnav" onclick={() => (editingNav = true)} title="Reorder or hide sidebar items"><Icon name="edit" size={13} />Edit sidebar</button>
      {/if}
    {/if}
    {#if !allOffers}<div class="timer"><WorkTimer offerId={data.offer.id} /></div>{/if}
    <button class="sync" onclick={sync} disabled={syncing} title="Pull calendar events and Fathom recordings now">
      <span class="spin" class:on={syncing}><Icon name="refresh" size={16} /></span>
      <span>
        {syncing ? 'Syncing' : 'Sync now'}
        <small>{data.lastSync ? `Last ${relative(data.lastSync.at)}` : 'Not synced yet'}</small>
      </span>
    </button>
    {#if data.user?.profile}
      <!-- you, in the bottom-left corner: opens Edit profile -->
      <a class="me" href="/profile" class:active={page.url.pathname === '/profile'} title="Edit profile">
        <Avatar profile={data.user.profile} size={34} />
        <span class="mn"><strong>{data.user.profile.name || data.user.profile.username}</strong><small>Edit profile</small></span>
      </a>
    {/if}
  </aside>

  <main class:loading={!!navigating.to}>
    {#if data.user?.viewAs}
      <div class="viewas" role="status">
        <span>Viewing as <b>@{data.user.viewAs.username}</b>. What you change here changes their data.</span>
        <button class="btn small" onclick={stopViewAs}>Stop</button>
      </div>
    {/if}
    <div class="offer-m"><OfferSwitcher offer={data.offer} offers={data.offers} compact /></div>
    {#if !allOffers}<div class="timer-m"><WorkTimer offerId={data.offer.id} compact /></div>{/if}
    {#if inReports && reports.length > 1}
      <div class="rtabs" role="navigation" aria-label="Reporting">
        {#each reports as r}
          <a href={r.href === '/reporting/bookings' || page.url.pathname.startsWith(r.href) ? r.href : (lastIn[navKey(r.href)] ?? r.href)} class:on={page.url.pathname.startsWith(r.href)} aria-current={page.url.pathname.startsWith(r.href) ? 'page' : undefined}>
            <Icon name={r.icon} size={15} />{r.label}{#if r.href === '/reporting/bookings' && data.formsNew}<span class="nbadge">{data.formsNew}</span>{/if}{#if r.href === '/reporting/feedback' && data.feedbackNew}<span class="nbadge">{data.feedbackNew}</span>{/if}
          </a>
        {/each}
      </div>
    {/if}
    {@render children()}
  </main>
</div>
{/if}

<Toasts />
<ConfirmDialog />
{#if data.user && !data.user.viewAs}<TaskAlerts />{/if}
{#if data.user}<Dialer /><CallPicker tz={data.tz} /><LeadPanel />{#if data.offer}<Tour />{/if}{/if}

<style>
  .shell {
    display: grid;
    grid-template-columns: var(--rail) 1fr;
    min-height: 100vh;
  }
  .rail {
    position: sticky;
    top: 0;
    height: 100vh;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 22px;
    padding: 22px 14px 18px;
    border-right: 1px solid var(--line-2);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 8px;
    text-decoration: none;
  }
  .mark {
    display: flex;
    align-items: center;
    gap: 2px;
    height: 30px;
  }
  .mark i {
    display: block;
    width: 6px;
    border-radius: 2px;
    background: var(--tone);
  }
  .mark i:nth-child(1) { height: 24px; }
  .mark i:nth-child(2) { height: 30px; }
  .mark i:nth-child(3) { height: 24px; }
  .mark i:nth-child(4) { height: 16px; width: 4px; }
  .name {
    display: grid;
    font-weight: 800;
    font-size: 17px;
    font-variation-settings: 'wdth' 115;
    letter-spacing: -0.01em;
    line-height: 1.1;
  }
  .name small {
    font-weight: 500;
    font-size: 12px;
    color: var(--ink-3);
    font-variation-settings: 'wdth' 100;
    letter-spacing: 0;
  }
  nav {
    display: grid;
    gap: 2px;
  }
  .offer {
    margin: -6px 0 -4px;
  }
  .offer-m {
    display: none;
  }
  nav a {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    height: 40px;
    padding: 0 12px;
    border-radius: 10px;
    text-decoration: none;
    font-weight: 600;
    color: var(--ink-2);
    transition: background 0.15s, color 0.15s;
  }
  nav a:hover {
    background: var(--iron-soft);
    color: var(--ink);
  }
  nav a.active {
    background: var(--raised);
    color: var(--ink);
    box-shadow: var(--shadow);
  }
  nav a.active::before {
    content: '';
    position: absolute;
    left: -14px;
    top: 9px;
    bottom: 9px;
    width: 4px;
    border-radius: 0 4px 4px 0;
    background: var(--blue);
  }
  /* you, in the bottom-left corner */
  .me {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 10px;
    padding: 8px 10px;
    border-radius: 12px;
    color: var(--ink);
    text-decoration: none;
  }
  .me:hover,
  .me.active {
    background: var(--iron-soft);
  }
  .mn {
    display: grid;
    min-width: 0;
  }
  .mn strong {
    font-size: 14px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mn small {
    font-size: 12px;
    color: var(--ink-3);
  }
  /* the tabs across the top of the reporting pages */
  .rtabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: -6px 0 18px;
    padding: 4px;
    width: fit-content;
    max-width: 100%;
    border-radius: 12px;
    background: var(--iron-soft);
  }
  .rtabs a {
    position: relative;
    display: inline-flex;
    align-items: center;
    height: 34px;
    padding: 0 12px;
    gap: 7px;
    font-size: 13.5px;
    font-weight: 600;
    border-radius: 9px;
    color: var(--ink-2);
    text-decoration: none;
    white-space: nowrap;
  }
  .rtabs a:hover {
    color: var(--ink);
  }
  .rtabs .nbadge {
    margin-left: 2px;
  }
  .rtabs a.on {
    background: var(--raised);
    color: var(--ink);
    box-shadow: var(--shadow);
  }
  .timer {
    margin-top: auto;
    margin-bottom: 10px;
  }
  .timer-m {
    display: none;
  }
  nav.hide {
    display: none;
  }
  .editnav {
    align-self: start;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 2px 0 0 10px;
    padding: 2px 4px;
    border: 0;
    background: none;
    font: inherit;
    font-size: 12px;
    color: var(--ink-3);
    cursor: pointer;
    opacity: 0.8;
  }
  .editnav:hover {
    color: var(--ink);
    opacity: 1;
  }
  .navedit {
    margin-top: 6px;
  }
  .lbl-s {
    display: none;
  }
  .sync {
    display: flex;
    gap: 10px;
    align-items: center;
    text-align: left;
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px dashed var(--line);
    background: transparent;
    font-weight: 600;
    font-size: 14px;
  }
  .sync:hover {
    border-style: solid;
  }
  .sync small {
    display: block;
    font-weight: 400;
    font-size: 12px;
    color: var(--ink-3);
  }
  .spin.on {
    display: inline-flex;
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin {
    to { transform: rotate(360deg); }
  }
  main {
    min-width: 0;
    padding: 30px clamp(16px, 3vw, 40px) 60px;
    transition: opacity 0.2s;
  }
  main.loading {
    opacity: 0.6;
  }

  @media (max-width: 860px) {
    .shell {
      grid-template-columns: 1fr;
    }
    .rail {
      position: fixed;
      inset: auto 0 0 0;
      top: auto;
      height: auto;
      z-index: 30;
      flex-direction: row;
      padding: 6px 8px calc(6px + env(safe-area-inset-bottom));
      background: color-mix(in srgb, var(--surface) 92%, transparent);
      backdrop-filter: blur(12px);
      border-right: 0;
      border-top: 1px solid var(--line-2);
      overflow: visible;
    }
    .brand,
    .me,
    .editnav,
    .navedit,
    .sync,
    .timer,
    .offer {
      display: none;
    }
    .offer-m {
      display: block;
      margin-bottom: 10px;
    }
    .timer-m {
      display: block;
      margin-bottom: 16px;
    }
    nav {
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      width: 100%;
    }
    nav a span {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    nav a:has(.lbl-s) .lbl {
      display: none;
    }
    nav a .nbadge {
      position: absolute;
      top: 2px;
      left: calc(50% + 6px);
      margin: 0;
      height: 16px;
      min-width: 16px;
      font-size: 10px;
    }
    .lbl-s {
      display: inline;
    }
    nav a {
      flex-direction: column;
      height: 52px;
      gap: 3px;
      padding: 6px 0;
      font-size: 11px;
      justify-content: center;
    }
    nav a.active::before {
      left: 30%;
      right: 30%;
      top: -6px;
      bottom: auto;
      width: auto;
      height: 3px;
      border-radius: 0 0 3px 3px;
    }
    main {
      padding: 20px 16px 96px;
    }
    nav a.desk {
      display: none;
    }
    /* report tabs wrap onto a second row rather than scroll sideways */
    .rtabs a {
      padding: 0 10px;
    }
  }
  .viewas {
    position: sticky;
    top: 0;
    z-index: 20;
    display: flex;
    gap: 10px;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    margin: -10px 0 16px;
    padding: 10px 14px;
    border-radius: 12px;
    background: var(--yellow, #f5c542);
    color: #1a1a1a;
    font-size: 14px;
  }
  .nbadge {
    margin-left: auto;
    min-width: 19px;
    height: 19px;
    padding: 0 5px;
    border-radius: 99px;
    background: var(--blue);
    color: #fff;
    font-size: 11px;
    font-weight: 800;
    display: inline-grid;
    place-items: center;
  }
</style>
