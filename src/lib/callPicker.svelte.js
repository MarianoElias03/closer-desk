// Opening a call from a list: one call (one recording) goes straight to its page; a person with
// several goes through a side panel listing each one first, so a call page is always one call.
import { goto } from '$app/navigation';

/** One entry per recording (a call with none is one entry), oldest first. */
export function callEntries(calls) {
  const out = [];
  for (const c of calls) {
    if (c.files > 1) for (let i = 1; i <= c.files; i++) out.push({ call: c, rec: i, of: c.files, href: callHref(c.id, i) });
    else out.push({ call: c, rec: null, of: c.files, href: callHref(c.id) });
  }
  return out;
}
export const callHref = (id, rec = null) => `/calls/${encodeURIComponent(id)}${rec ? `?r=${rec}` : ''}`;

export const picker = $state({ open: false, name: '', entries: [], from: null });

export async function openCall(c) {
  try {
    const r = await fetch(`/api/calls/${encodeURIComponent(c.id)}/related`);
    const entries = r.ok ? callEntries((await r.json()).calls) : [];
    if (entries.length > 1) {
      Object.assign(picker, { open: true, name: c.prospect || entries.find((e) => e.call.id === c.id)?.call.prospect || '', entries, from: c.id });
      return;
    }
  } catch {}
  goto(callHref(c.id));
}
export const closePicker = () => (picker.open = false);
