import { json, error } from '@sveltejs/kit';
import { getTemplate, templateKey, MAX_ATTACH } from '$lib/server/emailTemplates.js';
import { saveFile, removeFile, getFile } from '$lib/server/callFiles.js';

// files attached to a template. POST ?id=<template>: the file is the request body, its name in x-file-name
// (URI-encoded). DELETE ?id=<template>&file=<file id>.
export async function POST({ url, request }) {
  const t = getTemplate(url.searchParams.get('id'));
  if (!t) error(404, 'Template not found');
  const size = Number(request.headers.get('content-length')) || 0;
  const have = t.files.reduce((n, f) => n + f.size, 0);
  if (have + size > MAX_ATTACH) error(400, 'Attachments on a template can be 20 MB together at most (Gmail’s limit)');
  let name = 'attachment';
  try {
    name = decodeURIComponent(request.headers.get('x-file-name') || 'attachment');
  } catch {}
  try {
    const f = await saveFile(templateKey(t.id), name, request.headers.get('content-type'), request.body, size);
    if (have + f.size > MAX_ATTACH) {
      removeFile(templateKey(t.id), f.id);
      error(400, 'Attachments on a template can be 20 MB together at most (Gmail’s limit)');
    }
    return json({ template: getTemplate(t.id) });
  } catch (e) {
    if (e?.status) throw e;
    error(400, e.message);
  }
}
export function DELETE({ url }) {
  const t = getTemplate(url.searchParams.get('id'));
  if (!t) error(404, 'Template not found');
  const f = getFile(templateKey(t.id), url.searchParams.get('file'));
  if (!f) error(404, 'File not found');
  removeFile(templateKey(t.id), f.id);
  return json({ template: getTemplate(t.id) });
}
