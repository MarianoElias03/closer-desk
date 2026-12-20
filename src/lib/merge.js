// Lead details in messages: {firstName}, {fullName}, {username} and the rest, each with an optional
// fallback for when the lead doesn't have it: {firstName|mate}. Without one, the field's own default
// is used (e.g. "there" for a first name), so a message never goes out with a gap or a raw {code}.
// Shared by the automation editors (the Insert dropdown) and the server that fills messages in.

export const MERGE_FIELDS = [
  { key: 'firstName', label: 'First name', group: 'Lead', fallback: 'there' },
  { key: 'lastName', label: 'Last name', group: 'Lead', fallback: '' },
  { key: 'fullName', label: 'Full name', group: 'Lead', fallback: 'there' },
  { key: 'username', label: 'Instagram @handle', group: 'Lead', fallback: 'there' },
  { key: 'business', label: 'Business', group: 'Lead', fallback: 'your business' },
  { key: 'email', label: 'Email', group: 'Lead', fallback: '' },
  { key: 'phone', label: 'Phone', group: 'Lead', fallback: '' },
  { key: 'suburb', label: 'Suburb', group: 'Lead', fallback: '' },
  { key: 'callTime', label: 'Booked call time', group: 'Call', fallback: '' },
  { key: 'joinLink', label: 'Link to join the call', group: 'Call', fallback: '' },
  { key: 'offer', label: 'Offer name', group: 'Offer', fallback: '' },
  { key: 'myName', label: 'Your name', group: 'You', fallback: '' },
  { key: 'signature', label: 'Your email signature', group: 'You', fallback: '', email: true }
];
// older names that still work in saved messages
const ALIASES = { contact: 'fullName' };
const BY_KEY = Object.fromEntries(MERGE_FIELDS.map((f) => [f.key, f]));
export const TOKEN = /\{(\w+)(?:\|([^{}\n]*))?\}/g;

/** Fields for a kind of message: 'email' (everything), 'sms', 'instagram' (no signature or call link). */
export function fieldsFor(kind) {
  if (kind === 'email') return MERGE_FIELDS;
  if (kind === 'instagram') return MERGE_FIELDS.filter((f) => !f.email && !['email', 'phone', 'suburb', 'callTime', 'joinLink', 'myName'].includes(f.key));
  return MERGE_FIELDS.filter((f) => !f.email);
}

/** The text a field puts in: {key} or {key|fallback}. */
export const tokenFor = (key, fallback = '') => (String(fallback).trim() ? `{${key}|${String(fallback).trim().replace(/[{}|\n]/g, '')}}` : `{${key}}`);

/**
 * Lead details as values: first and last name from the contact (an @handle counts as the Instagram
 * username, not a name). Empty strings where there's nothing; fallbacks are applied when filling.
 */
export function leadValues(lead = {}) {
  const contact = String(lead.contact || '').trim();
  const isHandle = /^@[\w.]{1,30}$/.test(contact);
  const name = isHandle ? '' : contact;
  const parts = name.split(/\s+/).filter(Boolean);
  const username = isHandle ? contact : lead.username ? `@${String(lead.username).replace(/^@/, '')}` : '';
  return {
    firstName: parts[0] || '',
    lastName: parts.length > 1 ? parts.slice(1).join(' ') : '',
    fullName: name,
    username,
    business: String(lead.business || '').trim(),
    email: String(lead.email || '').trim(),
    phone: String(lead.phone || '').trim(),
    suburb: String(lead.suburb || '').trim()
  };
}

/**
 * Fill a message. A field with a value uses it; otherwise its own fallback ({firstName|mate}), else the
 * field's default. Unknown {codes} are left as typed (so they can be flagged).
 */
export function fillMerge(text, values = {}) {
  let blank = false;
  const out = String(text || '').replace(TOKEN, (m, rawKey, fb) => {
    const v = fillOne(rawKey, fb, values);
    if (v === '') blank = true;
    return v == null ? m : v;
  });
  // a field that came out empty: no double space or space before a comma left behind
  return blank ? out.replace(/[ \t]{2,}/g, ' ').replace(/ +([,.!?;:])/g, '$1').replace(/ +$/gm, '') : out;
}
function fillOne(rawKey, fb, values) {
  {
    const key = ALIASES[rawKey] || rawKey;
    const known = key in values || key in BY_KEY;
    if (!known) return null;
    const v = values[key];
    if (v != null && String(v).trim() !== '') return String(v);
    if (fb != null) return fb.trim();
    // the old {contact} and {business} fell back on each other
    if (key === 'fullName' && values.business) return values.business;
    if (key === 'business' && values.fullName) return values.fullName;
    return BY_KEY[key]?.fallback ?? '';
  }
}

/** {codes} in a message that aren't fields (typos, say). */
export function unknownFields(text, extra = []) {
  const ok = new Set([...MERGE_FIELDS.map((f) => f.key), ...Object.keys(ALIASES), ...extra]);
  return [...new Set([...String(text || '').matchAll(TOKEN)].map((m) => m[1]).filter((k) => !ok.has(k)))];
}

/** Is a field used (with or without a fallback)? */
export const usesField = (text, key) => new RegExp(`\\{${key}(\\|[^{}\\n]*)?\\}`).test(String(text || ''));
