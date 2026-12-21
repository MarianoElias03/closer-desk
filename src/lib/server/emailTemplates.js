import fs from 'node:fs';
import { db, currentUser } from './db.js';
import { listFiles, getFile, removeFilesFor } from './callFiles.js';
import { fillForLead } from './automations.js';

/**
 * Email templates: a subject, a message (with {firstName|there} style lead details) and files to attach,
 * that you start an email to a lead from. Yours on every offer, or kept to one. The attached files are
 * stored like recordings, as call_files under 'tpl:<id>', and count towards your storage.
 */
export const MAX_ATTACH = 20 * 1024 * 1024; // Gmail takes 25 MB in all, and attachments grow a third on the way

const uid = () => {
  const u = currentUser();
  if (u == null) throw new Error('Not signed in');
  return u;
};
const key = (id) => `tpl:${Number(id)}`;
const shapeFile = (f) => ({ id: f.id, name: f.name, size: f.size, mime: f.mime });
const shape = (r) => ({ id: r.id, name: r.name, subject: r.subject, body: r.body, offerId: r.offer_id, updatedAt: r.updated_at, files: listFiles(key(r.id)).map(shapeFile) });

/** Your templates; with an offer, only the ones for every offer or that one. */
export function listTemplates(offerId = null) {
  const rows = db.prepare('SELECT * FROM email_templates WHERE user_id = ? ORDER BY name COLLATE NOCASE, id').all(uid());
  return rows.filter((r) => offerId == null || r.offer_id == null || r.offer_id === offerId).map(shape);
}

export function getTemplate(id) {
  const r = db.prepare('SELECT * FROM email_templates WHERE id = ? AND user_id = ?').get(Number(id), uid());
  return r ? shape(r) : null;
}

/** Make or change one: { id?, name, subject, body, offerId }. */
export function saveTemplate(t) {
  const userId = uid();
  const name = String(t.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) throw new Error('Give the template a name');
  const subject = String(t.subject || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const body = String(t.body || '').replace(/\r\n/g, '\n').slice(0, 20000);
  let offerId = t.offerId == null || t.offerId === '' ? null : Number(t.offerId);
  if (offerId != null && !db.prepare('SELECT 1 FROM offers WHERE id = ? AND user_id = ?').get(offerId, userId)) offerId = null;
  const now = new Date().toISOString();
  if (t.id) {
    const n = db.prepare('UPDATE email_templates SET name = ?, subject = ?, body = ?, offer_id = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(name, subject, body, offerId, now, Number(t.id), userId).changes;
    if (!n) throw new Error('Template not found');
    return getTemplate(t.id);
  }
  const id = db.prepare('INSERT INTO email_templates(user_id, offer_id, name, subject, body, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?)').run(userId, offerId, name, subject, body, now, now).lastInsertRowid;
  return getTemplate(id);
}

export function deleteTemplate(id) {
  if (!getTemplate(id)) throw new Error('Template not found');
  removeFilesFor(key(id));
  db.prepare('DELETE FROM email_templates WHERE id = ? AND user_id = ?').run(Number(id), uid());
}

/** Every template's files go when the account does (the rows go with the user's other rows). */
export function deleteTemplatesOf(userId) {
  for (const r of db.prepare('SELECT id FROM email_templates WHERE user_id = ?').all(userId)) removeFilesFor(key(r.id));
  db.prepare('DELETE FROM email_templates WHERE user_id = ?').run(userId);
}

export const templateKey = key;

/** Templates for the email box on a lead, with the lead's details filled in. */
export function templatesForLead(offerId, leadId, fromEmail) {
  return listTemplates(offerId).map((t) => ({ id: t.id, name: t.name, files: t.files, ...fillForLead(leadId, t.subject, t.body, fromEmail) }));
}

/** The files to attach, read from disk: only files on that template, which must be yours. */
export function attachmentsFor(templateId, fileIds = []) {
  if (!templateId) return [];
  const t = getTemplate(templateId);
  if (!t) throw new Error('That template is gone');
  const want = new Set([].concat(fileIds).map(Number));
  const out = [];
  let total = 0;
  for (const f of t.files.filter((x) => want.has(x.id))) {
    const full = getFile(key(t.id), f.id);
    if (!full) continue;
    total += full.size;
    if (total > MAX_ATTACH) throw new Error('The attachments are over 20 MB together. Gmail won’t send that much; take one off or make them smaller.');
    out.push({ filename: full.name.replace(/["\r\n]/g, ''), type: full.mime || 'application/octet-stream', data: fs.readFileSync(full.path) });
  }
  return out;
}
