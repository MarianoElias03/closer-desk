<script>
  // Stripe on a lead: ask for a payment (a link by text or email, or an invoice Stripe emails), see what's
  // paid, chase or cancel what isn't. Paid amounts set the cash on the lead's close.
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import Icon from './Icon.svelte';
  import { toast } from '$lib/toast.svelte.js';
  import { ask } from '$lib/confirm.svelte.js';
  import { relative } from '$lib/fmt.js';

  let { lead, offer, smsOn = false } = $props();
  let payments = $state([]);
  let loaded = $state(false);
  let form = $state(null);
  let busy = $state(false);

  const STATUS = { open: ['Unpaid', 't-yellow'], paid: ['Paid', 't-green'], failed: ['Payment failed', 't-red'], void: ['Cancelled', 't-iron'], refunded: ['Refunded', 't-iron'] };
  async function load() {
    const r = await fetch(`/api/stripe?lead=${lead.id}`);
    if (r.ok) payments = (await r.json()).payments;
    loaded = true;
  }
  onMount(load);
  const paidTotal = $derived(payments.reduce((n, p) => n + p.paid - p.refunded, 0));

  function start() {
    form = { kind: 'link', amount: offer?.price || '', description: offer?.name || '', dueDays: 7, send: smsOn && lead.phone ? 'sms' : lead.email ? 'email' : 'none' };
  }
  async function post(body) {
    const r = await fetch('/api/stripe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || 'Stripe didn’t take it');
    return j;
  }
  async function submit(e) {
    e.preventDefault();
    busy = true;
    try {
      const j = await post({ action: 'request', lead: lead.id, ...form });
      toast(form.kind === 'invoice' ? 'Invoice sent by Stripe' : j.sentBy ? `Payment link sent by ${j.sentBy === 'sms' ? 'text' : 'email'}` : 'Payment link made. Copy it below.');
      form = null;
      await load();
      await invalidateAll();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }
  async function remind(p, channel) {
    try {
      await post({ action: 'remind', id: p.id, channel });
      toast('Reminder sent');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  async function cancel(p) {
    if (!(await ask(`${p.kind === 'invoice' ? 'The invoice is voided' : 'The link stops working'} in Stripe. They can't pay it after this.`, { title: 'Cancel this payment request?', yes: 'Cancel it', no: 'Keep it' }))) return;
    try {
      await post({ action: 'cancel', id: p.id });
      await load();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  async function copy(url) {
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copied');
    } catch {
      toast('Copy didn’t work. Open the link instead.', 'error');
    }
  }
</script>

<div class="pay">
  <div class="ph">
    <h2><Icon name="dollar" size={18} />Payments</h2>
    {#if paidTotal > 0}<span class="tot">{paidTotal.toLocaleString('en-AU', { style: 'currency', currency: (payments[0]?.currency || 'aud').toUpperCase() })} paid</span>{/if}
    <span class="grow"></span>
    {#if !form}<button class="btn small primary" onclick={start}><Icon name="plus" size={14} />Request payment</button>{/if}
  </div>

  {#if form}
    <form class="req" onsubmit={submit}>
      <div class="seg" role="radiogroup" aria-label="How">
        <label class:on={form.kind === 'link'}><input type="radio" bind:group={form.kind} value="link" />Payment link</label>
        <label class:on={form.kind === 'invoice'}><input type="radio" bind:group={form.kind} value="invoice" />Invoice</label>
      </div>
      <div class="row">
        <label class="field">Amount<input type="number" min="0.5" step="0.01" bind:value={form.amount} required /></label>
        <label class="field grow2">For<input bind:value={form.description} maxlength="200" placeholder="12-week coaching, deposit" required /></label>
      </div>
      {#if form.kind === 'invoice'}
        <label class="field">Due in (days)<input type="number" min="0" max="90" bind:value={form.dueDays} /></label>
        <p class="faint small">{lead.email ? `Stripe emails it to ${lead.email}, with a PDF and a pay button.` : 'Add their email to the lead first: Stripe emails the invoice.'}</p>
      {:else}
        <label class="field">Send it
          <select bind:value={form.send}>
            <option value="sms" disabled={!smsOn || !lead.phone}>By text{!smsOn ? ' (add a phone system)' : !lead.phone ? ' (no number)' : ''}</option>
            <option value="email" disabled={!lead.email}>By email{!lead.email ? ' (no email)' : ''}</option>
            <option value="none">Don't send, I'll copy the link</option>
          </select>
        </label>
      {/if}
      <div class="acts">
        <button class="btn primary" disabled={busy || (form.kind === 'invoice' && !lead.email)}>{busy ? 'Working…' : form.kind === 'invoice' ? 'Send invoice' : 'Make link'}</button>
        <button type="button" class="btn ghost" onclick={() => (form = null)}>Cancel</button>
      </div>
    </form>
  {/if}

  {#if payments.length}
    <ul class="list">
      {#each payments as p (p.id)}
        <li>
          <div class="l1">
            <strong>{p.label}</strong>
            <span class="chip {STATUS[p.status]?.[1]}">{STATUS[p.status]?.[0] || p.status}</span>
            <span class="faint small">{p.kind === 'invoice' ? `Invoice${p.number ? ` ${p.number}` : ''}` : 'Link'} · {relative(p.paidAt || p.createdAt)}</span>
          </div>
          <div class="l2 muted small">{p.description}{p.refunded ? ` · ${p.refunded.toLocaleString('en-AU', { style: 'currency', currency: p.currency.toUpperCase() })} refunded` : ''}{p.reminders ? ` · ${p.reminders} reminder${p.reminders === 1 ? '' : 's'} sent` : ''}</div>
          <div class="l3">
            {#if p.url}<a class="btn small ghost" href={p.url} target="_blank" rel="noopener"><Icon name="external" size={13} />{p.kind === 'invoice' ? 'Invoice' : 'Open'}</a>{/if}
            {#if p.pdf}<a class="btn small ghost" href={p.pdf} target="_blank" rel="noopener"><Icon name="upload" size={13} />PDF</a>{/if}
            {#if p.url && p.status === 'open' && p.kind === 'link'}<button class="btn small ghost" onclick={() => copy(p.url)}><Icon name="link" size={13} />Copy</button>{/if}
            {#if p.status === 'open' || p.status === 'failed'}
              {#if lead.email}<button class="btn small ghost" onclick={() => remind(p, 'email')}><Icon name="mail" size={13} />Remind by email</button>{/if}
              {#if smsOn && lead.phone}<button class="btn small ghost" onclick={() => remind(p, 'sms')}><Icon name="phone" size={13} />Remind by text</button>{/if}
              <button class="btn small ghost danger" onclick={() => cancel(p)}><Icon name="x" size={13} />Cancel</button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {:else if loaded && !form}
    <p class="faint small">No payment requests yet. Paid amounts set the cash on their close automatically.</p>
  {/if}
</div>

<style>
  .pay {
    display: grid;
    gap: 12px;
  }
  .ph {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
  .ph h2 {
    margin: 0;
    font-size: 17px;
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .ph .btn {
    display: inline-flex;
    gap: 5px;
    align-items: center;
  }
  .tot {
    font-weight: 700;
    color: var(--green);
    font-size: 14px;
  }
  .grow {
    flex: 1;
  }
  .req {
    display: grid;
    gap: 10px;
    padding: 12px;
    border-radius: var(--r-ctl);
    background: var(--raised);
    border: 1px solid var(--line-2);
  }
  .req p {
    margin: 0;
  }
  .seg {
    display: flex;
    gap: 6px;
  }
  .seg label {
    padding: 6px 12px;
    border-radius: 999px;
    border: 1px solid var(--line);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
  .seg label.on {
    background: var(--ink);
    color: var(--surface);
    border-color: var(--ink);
  }
  .seg input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
    gap: 8px;
  }
  .acts {
    display: flex;
    gap: 8px;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .list li {
    display: grid;
    gap: 4px;
    padding: 10px 12px;
    border-radius: var(--r-ctl);
    background: var(--raised);
    border: 1px solid var(--line-2);
    min-width: 0;
  }
  .l1 {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .l2 {
    overflow-wrap: anywhere;
  }
  .l3 {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .l3 .btn {
    display: inline-flex;
    gap: 4px;
    align-items: center;
  }
  .danger {
    color: var(--red);
  }
  .chip {
    font-size: 11.5px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 999px;
  }
  .small {
    font-size: 13px;
  }
  @media (max-width: 520px) {
    .row {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
