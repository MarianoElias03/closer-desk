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

/** "Admin time, Tue 22 Dec 9am" / "Tue 22 Dec, 2:30pm" */
export function remindLabel(t, tz) {
  const d = new Date(t.remindAt);
  const day = new Intl.DateTimeFormat('en-AU', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).format(d);
  const time = new Intl.DateTimeFormat('en-AU', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(d).replace(':00', '').replace(/\s/g, '').toLowerCase();
  return `${t.when === 'admin' ? 'Admin time, ' : ''}${day}, ${time}`;
}
