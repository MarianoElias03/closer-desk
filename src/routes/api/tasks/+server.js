import { json, error } from '@sveltejs/kit';
import { listTasks, dueTasks, saveTask, setDone, deleteTask, reschedule, recentDone } from '$lib/server/tasks.js';
import { callbackCalendarFor } from '$lib/server/callbackCal.js';

// your tasks. GET ?lead=<id> (that lead's), ?due=1 (reminded and not done), or every open one.
// POST { id?, leadId?, title, note, when: 'admin'|'time'|'day', date, time } to make or change one,
// or { id, done: true|false }, or { id, action: 'reschedule', date, time? } (ids 'cb-<lead>' and 'cc-<call>' are
// callbacks shown as tasks). GET ?done=1: done in the last two weeks. DELETE ?id=
export function GET({ url }) {
  if (url.searchParams.get('due')) return json({ tasks: dueTasks() });
  if (url.searchParams.get('done')) return json({ tasks: recentDone() });
  const lead = url.searchParams.get('lead');
  return json({ tasks: lead ? listTasks({ leadId: lead }) : listTasks({ open: true }) });
}
export async function POST({ request, locals }) {
  const b = await request.json().catch(() => ({}));
  try {
    if (b.id && typeof b.done === 'boolean') return json({ task: setDone(b.id, b.done) });
    if (b.id && b.action === 'reschedule') {
      const r = reschedule(b.id, b.date, b.time);
      // a callback moved onto (or off) your calendar
      if (r.leadId) await callbackCalendarFor(r.leadId);
      return json(r);
    }
    return json({ task: saveTask(b, locals.offer?.id ?? null) });
  } catch (e) {
    error(400, e.message);
  }
}
export function DELETE({ url }) {
  try {
    deleteTask(url.searchParams.get('id'));
    return json({ ok: true });
  } catch (e) {
    error(404, e.message);
  }
}
