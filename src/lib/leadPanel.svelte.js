// The lead side panel: opens over any page, shows the lead with its timeline and a note box, and has
// a button to the full lead page.
import { picker } from './callPicker.svelte.js';

export const leadPanel = $state({ open: false, id: null, href: '', data: null, error: '' });

export async function loadLead() {
  if (!leadPanel.id) return;
  try {
    const r = await fetch(`/api/leads/${leadPanel.id}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || 'Could not open the lead');
    leadPanel.data = j;
    leadPanel.error = '';
  } catch (e) {
    leadPanel.error = e.message;
  }
}

/** Open a lead in the side panel. href: its full page (with the list's filters, when it has them). */
export function openLead(id, href = `/leads/${id}`) {
  picker.open = false; // never two panels at once
  Object.assign(leadPanel, { open: true, id: Number(id), href, data: leadPanel.id === Number(id) ? leadPanel.data : null, error: '' });
  return loadLead();
}
export const closeLead = () => (leadPanel.open = false);
