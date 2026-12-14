import { json, error } from '@sveltejs/kit';
import { tallyForms, addForm, checkAllForms, setAlertEmail, testAlert, tallyReady } from '$lib/server/forms.js';

const fail = (e) => error(400, String(e?.message || e));

// GET: the forms in your Tally account, for picking one to add
export async function GET() {
  if (!tallyReady()) error(400, 'Tally is not connected. Add TALLY_API_KEY to the server .env file.');
  try {
    return json({ forms: await tallyForms() });
  } catch (e) {
    fail(e);
  }
}

// POST { action: 'add', id, offerId } | { action: 'check' } | { action: 'alertEmail', email } | { action: 'test' }
export async function POST({ request }) {
  const b = await request.json().catch(() => ({}));
  try {
    if (b.action === 'add') return json({ form: await addForm(b.id, b.offerId == null ? null : Number(b.offerId)) });
    if (b.action === 'check') return json(await checkAllForms());
    if (b.action === 'alertEmail') return json({ ok: true, email: (setAlertEmail(b.email), b.email || '') });
    if (b.action === 'test') return json(await testAlert());
  } catch (e) {
    fail(e);
  }
  error(400, 'Unknown action');
}
