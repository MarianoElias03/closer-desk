// Opening a call from a list: a quick side panel with who they are, the outcome to mark off, and their
// lead's history. "Open call page" (or a call in the history) goes to the full call page.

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

// the panel: the call, their other calls, their lead (with its timeline) once loaded
export const picker = $state({ open: false, id: null, data: null, lead: null, error: '' });

export async function loadCallPanel() {
  const id = picker.id;
  if (!id) return;
  try {
    const r = await fetch(`/api/calls/${encodeURIComponent(id)}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || 'Could not open the call');
    if (picker.id !== id) return;
    picker.data = j;
    picker.error = '';
    if (j.leadId) {
      const l = await fetch(`/api/leads/${j.leadId}`);
      if (picker.id === id) picker.lead = l.ok ? await l.json() : null;
    } else picker.lead = null;
  } catch (e) {
    picker.error = e.message;
  }
}

export function openCall(c) {
  const same = picker.id === c.id;
  Object.assign(picker, { open: true, id: c.id, data: same ? picker.data : null, lead: same ? picker.lead : null, error: '' });
  return loadCallPanel();
}
export const closePicker = () => (picker.open = false);
