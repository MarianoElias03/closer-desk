<script>
  import { ask } from '$lib/confirm.svelte.js';
  // Settings: pre-call forms from Tally (which form is for which offer, and which answers tag someone
  // as not qualified or to check), and how you hear a form came in (this browser, and/or email).
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import Icon from './Icon.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { relative } from '$lib/fmt.js';
  import { pushSupported, pushState, pushOn, pushOff } from '$lib/push.js';

  let { forms } = $props();
  const offers = $derived((page.data.offers || []).filter((o) => !o.archived && o.roles.includes('closing')));

  async function call(url, method, body) {
    const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || 'That did not work');
    return j;
  }

  // ---------- notifications ----------
  let push = $state('…');
  let pushBusy = $state(false);
  onMount(async () => (push = await pushState().catch(() => 'off')));
  async function togglePush() {
    pushBusy = true;
    try {
      if (push === 'on') await pushOff(), (push = 'off'), toast('Notifications off for this browser');
      else await pushOn(), (push = 'on'), toast('Notifications on for this browser');
      invalidateAll();
    } catch (e) {
      toast(e.message, 'error');
      push = await pushState().catch(() => 'off');
    } finally {
      pushBusy = false;
    }
  }
  async function setEmail(e) {
    try {
      await call('/api/forms', 'POST', { action: 'alertEmail', email: e.currentTarget.value });
      toast(e.currentTarget.value ? `Form alerts will go to ${e.currentTarget.value}` : 'No more form alert emails');
      invalidateAll();
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  let testing = $state(false);
  async function test() {
    testing = true;
    try {
      const j = await call('/api/forms', 'POST', { action: 'test' });
      const bits = [j.pushed ? `a notification to ${j.pushed} device${j.pushed === 1 ? '' : 's'} (browsers and phones)` : null, j.emailed ? `an email to ${j.emailed}` : null].filter(Boolean);
      toast(bits.length ? `Sent ${bits.join(' and ')}` : 'Nothing to send to yet. Turn on notifications here, or sign in to the Android app and allow notifications.', bits.length ? undefined : 'error');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      testing = false;
    }
  }

  // ---------- forms ----------
  let checking = $state(false);
  async function checkNow() {
    checking = true;
    try {
      const j = await call('/api/forms', 'POST', { action: 'check' });
      toast(j.errors?.length ? j.errors[0] : j.added ? `${j.added} new form answer${j.added === 1 ? '' : 's'}` : 'No new answers', j.errors?.length ? 'error' : undefined);
      invalidateAll();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      checking = false;
    }
  }
  let picking = $state(null); // the forms in Tally, while adding one
  let pickId = $state('');
  let pickOffer = $state(page.data.offer?.id ?? '');
  let adding = $state(false);
  async function startAdd() {
    try {
      const j = await call('/api/forms', 'GET');
      picking = j.forms.filter((f) => !forms.list.some((x) => x.id === f.id));
      pickId = picking[0]?.id || '';
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  async function add() {
    adding = true;
    try {
      const { form } = await call('/api/forms', 'POST', { action: 'add', id: pickId, offerId: pickOffer === '' ? null : Number(pickOffer) });
      toast(`${form.name} added. Answers already in came in without notifying you.`);
      picking = null;
      invalidateAll();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      adding = false;
    }
  }
  async function setOffer(f, e) {
    try {
      await call(`/api/forms/${f.id}`, 'PATCH', { offerId: e.currentTarget.value === '' ? null : Number(e.currentTarget.value) });
      toast('Saved');
      invalidateAll();
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  async function remove(f) {
    if (!(await ask(`Stop reading "${f.name}"? Its answers in Closer Desk are deleted too. Nothing changes in Tally.`, { yes: 'Yes, stop' }))) return;
    await call(`/api/forms/${f.id}`, 'DELETE');
    toast('Form removed');
    invalidateAll();
  }

  // rules: one per answer, "Not qualified" or "Check on the call"; everything else is qualified
  const ruleOf = (f, q, a) => f.rules.find((r) => r.questionId === q.id && r.answer.toLowerCase() === a.toLowerCase())?.tag || '';
  async function setRule(f, q, a, tag) {
    const rest = f.rules.filter((r) => !(r.questionId === q.id && r.answer.toLowerCase() === a.toLowerCase()));
    const rules = tag ? [...rest, { questionId: q.id, question: q.title, answer: a, tag }] : rest;
    try {
      await call(`/api/forms/${f.id}`, 'PATCH', { rules });
      invalidateAll();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  // rules for an answer or question that's no longer on the form
  const stale = (f) => f.rules.filter((r) => !f.questions.some((q) => q.id === r.questionId && q.options.some((o) => o.toLowerCase() === r.answer.toLowerCase())));
  const choiceQs = (f) => f.questions.filter((q) => !q.contact && q.options.length);
  const hiddenOk = (f) => ['email', 'phone', 'name'].filter((k) => f.questions.some((q) => q.contact === k && q.type === 'HIDDEN_FIELDS'));
  let openRules = $state({});
</script>

<section class="panel settings-card" id="notifications">
  <h2>Notifications</h2>
  <p class="muted">How you hear that a pre-call form came in.</p>
  <div class="rows">
    <div class="row">
      <div>
        <strong>This browser</strong>
        <p class="muted small">
          {#if push === 'unsupported'}This browser can't show notifications.
          {:else if push === 'blocked'}Blocked for this site. Allow notifications in the browser's site settings, then come back.
          {:else if push === 'on'}On. A notification pops up here, even with Closer Desk closed.
          {:else}Off. Turn it on in each browser you want them in, on your computer or phone.{/if}
          {#if forms.browsers}{forms.browsers} browser{forms.browsers === 1 ? '' : 's'} getting them.{/if}
        </p>
      </div>
      {#if pushSupported() && push !== 'blocked'}
        <button class="btn small" class:primary={push !== 'on'} onclick={togglePush} disabled={pushBusy || push === '…'}>{push === 'on' ? 'Turn off' : 'Turn on'}</button>
      {/if}
    </div>
    <div class="row">
      <div>
        <strong>Email</strong>
        <p class="muted small">Sent from and to the account you pick, with every answer in it.</p>
      </div>
      <select value={forms.alertEmail} onchange={setEmail} aria-label="Email form alerts to">
        <option value="">No emails</option>
        {#each forms.accounts as a}<option value={a}>{a}</option>{/each}
      </select>
    </div>
  </div>
  <button class="btn small" onclick={test} disabled={testing}><Icon name="send" size={15} />{testing ? 'Sending' : 'Send a test'}</button>
</section>

<section class="panel settings-card" id="forms">
  <h2>Pre-call forms</h2>
  {#if !forms.ready}
    <p class="muted">Tally isn't connected. Paste your Tally API key under Connections.</p>
  {:else}
    <p class="muted">Closer Desk reads new answers from Tally every 3 minutes and puts them on the person's call, matched by the phone, email and name in the booking link. Questions you add or change on the form show up here by themselves.</p>

    {#each forms.list as f (f.id)}
      {@const hid = hiddenOk(f)}
      {@const old = stale(f)}
      <div class="form">
        <div class="fhead">
          <div>
            <strong>{f.name}</strong>
            <p class="muted small">
              <a href={f.url} target="_blank" rel="noopener">{f.url.replace('https://', '')}</a> ·
              {f.checkedAt ? `checked ${relative(f.checkedAt)}` : 'not checked yet'}
            </p>
          </div>
          <select value={f.offerId ?? ''} onchange={(e) => setOffer(f, e)} aria-label="Offer for {f.name}">
            <option value="">Any offer</option>
            {#each offers as o}<option value={o.id}>{o.name}</option>{/each}
          </select>
        </div>
        {#if f.error}<p class="err small">{f.error}</p>{/if}
        {#if hid.length < 3}
          <p class="warn small">
            Missing hidden field{3 - hid.length === 1 ? '' : 's'}: {['email', 'phone', 'name'].filter((k) => !hid.includes(k)).join(', ')}. Without them, answers can only be matched to calls by the name people type.
          </p>
        {/if}
        {#if old.length}
          <p class="warn small">{old.length} rule{old.length === 1 ? ' is' : 's are'} for an answer that's no longer on the form: {old.map((r) => `"${r.answer}"`).join(', ')}. Set it again on the new answer.</p>
        {/if}

        <button class="linkish" onclick={() => (openRules[f.id] = !openRules[f.id])}>
          {openRules[f.id] ? 'Hide' : 'Set'} which answers count as not qualified ({f.rules.length} set)
        </button>
        {#if openRules[f.id]}
          <p class="muted small">Pick a tag for any answer. Someone with none of these is tagged Qualified.</p>
          <div class="rules">
            {#each choiceQs(f) as q (q.id)}
              <div class="q">
                <span class="qt">{q.title}</span>
                {#each q.options as a}
                  {@const t = ruleOf(f, q, a)}
                  <label class="opt">
                    <span>{a}</span>
                    <select value={t} class="t-{t === 'not' ? 'red' : t === 'check' ? 'yellow' : 'none'}" onchange={(e) => setRule(f, q, a, e.currentTarget.value)} aria-label="Tag for {a}">
                      <option value="">No tag</option>
                      <option value="check">Check on the call</option>
                      <option value="not">Not qualified</option>
                    </select>
                  </label>
                {/each}
              </div>
            {:else}
              <p class="muted small">No multiple-choice questions on this form yet.</p>
            {/each}
          </div>
        {/if}
        <div class="acts"><button class="btn small ghost" onclick={() => remove(f)}>Remove</button></div>
      </div>
    {/each}

    {#if picking}
      <div class="add">
        {#if picking.length}
          <select bind:value={pickId} aria-label="Tally form">
            {#each picking as p}<option value={p.id}>{p.name}{p.submissions != null ? ` (${p.submissions} answers)` : ''}</option>{/each}
          </select>
          <select bind:value={pickOffer} aria-label="Offer it's for">
            <option value="">Any offer</option>
            {#each offers as o}<option value={o.id}>{o.name}</option>{/each}
          </select>
          <button class="btn small primary" onclick={add} disabled={adding || !pickId}>{adding ? 'Adding' : 'Add form'}</button>
        {:else}
          <span class="muted small">Every form in your Tally account is already here.</span>
        {/if}
        <button class="btn small ghost" onclick={() => (picking = null)}>Cancel</button>
      </div>
    {/if}
    <div class="acts">
      {#if !picking}<button class="btn small" onclick={startAdd}><Icon name="plus" size={15} />Add a Tally form</button>{/if}
      {#if forms.list.length}<button class="btn small" onclick={checkNow} disabled={checking}><Icon name="refresh" size={15} />{checking ? 'Checking' : 'Check for answers now'}</button>{/if}
    </div>
  {/if}
</section>

<style>
  .rows {
    display: grid;
    gap: 14px;
    margin: 14px 0;
  }
  .row,
  .fhead {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 10px 16px;
  }
  .row > div,
  .fhead > div {
    min-width: 0;
    flex: 1 1 240px;
  }
  .small {
    font-size: 13px;
    margin: 2px 0 0;
  }
  select {
    height: 34px;
    border-radius: 8px;
    border: 1px solid var(--line);
    padding: 0 8px;
    font: inherit;
    font-size: 13px;
    max-width: 100%;
    background: var(--raised, #fff);
  }
  .form {
    display: grid;
    gap: 8px;
    padding: 14px;
    margin: 14px 0;
    border: 1px solid var(--line-2);
    border-radius: 12px;
  }
  .fhead a {
    color: var(--blue);
  }
  .err {
    color: var(--red);
  }
  .warn {
    color: var(--ink);
    background: var(--yellow-soft, #fff6d6);
    padding: 8px 10px;
    border-radius: 8px;
  }
  .linkish {
    justify-self: start;
    border: 0;
    background: none;
    padding: 0;
    color: var(--blue);
    font: inherit;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
  }
  .rules {
    display: grid;
    gap: 14px;
  }
  .q {
    display: grid;
    gap: 6px;
  }
  .qt {
    font-weight: 700;
    font-size: 13.5px;
  }
  .opt {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    font-size: 13.5px;
    padding-left: 10px;
  }
  .opt span {
    min-width: 0;
  }
  .opt select {
    flex: none;
    width: 170px;
  }
  .opt select.t-red,
  .opt select.t-yellow {
    background: var(--tone-soft);
    border-color: var(--tone);
    font-weight: 600;
  }
  .add,
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .acts {
    margin-top: 4px;
  }
</style>
