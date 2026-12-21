// Tasks in the browser: the ones that have reminded you (shown as an alert on every page) and the
// wording for when a task reminds you.
import { toast } from '$lib/toast.svelte.js';

export const taskState = $state({ due: [], version: 0 });

export async function refreshDue() {
  try {
    const r = await fetch('/api/tasks?due=1');
    if (r.ok) taskState.due = (await r.json()).tasks;
  } catch {}
}

/** Tick a task done (or not). Everything showing tasks reloads. */
export async function markDone(t, done = true) {
  const r = await fetch('/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: t.id, done }) });
  if (!r.ok) return toast('Could not update that task', 'error'), null;
  taskState.version++;
  await refreshDue();
  if (done) toast(`Done: ${t.title}`);
  return (await r.json()).task;
}

/** Where a task opens: its lead, or the sales call a callback came from (on that offer). */
export function hrefOf(t) {
  if (t.leadId) return `/leads/${t.leadId}?offer=${t.offerId}`;
  if (String(t.id).startsWith('cc-')) return `/calls/${encodeURIComponent(String(t.id).slice(3))}?offer=${t.offerId}`;
  return null;
}

/** Move a task or callback to another day (and maybe a time). */
export async function rescheduleTask(t, date, time) {
  const r = await fetch('/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: t.id, action: 'reschedule', date, time }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return toast(j.message || 'Could not move it', 'error'), false;
  taskState.version++;
  await refreshDue();
  toast(`Moved to ${new Date(`${date}T12:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}${time ? ` at ${time}` : ''}${String(t.id).startsWith('cb-') && time ? ', on your calendar' : ''}`);
  return true;
}

/** "Admin time, Tue 22 Dec 9am" / "Tue 22 Dec, 2:30pm" */
export function remindLabel(t, tz) {
  const d = new Date(t.remindAt);
  const day = new Intl.DateTimeFormat('en-AU', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).format(d);
  const time = new Intl.DateTimeFormat('en-AU', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(d).replace(':00', '').replace(/\s/g, '').toLowerCase();
  return `${t.when === 'admin' ? 'Admin time, ' : ''}${day}, ${time}`;
}
