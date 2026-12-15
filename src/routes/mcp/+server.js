import { json } from '@sveltejs/kit';
import { authorised, handleRpc } from '$lib/server/mcp.js';
import { syncCallbackEvents } from '$lib/server/callbackCal.js';
import { actor, asUser, ownerId } from '$lib/server/db.js';
import { keyFor } from '$lib/server/apiKeys.js';
import { allow } from '$lib/server/auth.js';

// MCP over Streamable HTTP, stateless: every POST carries one JSON-RPC message (or a batch) and
// gets a plain JSON reply. Two ways in, both "Authorization: Bearer <key>":
// - the server's own CLOSER_MCP_TOKEN (Alfred): works on the first account, can change things
// - a personal access key someone made in Settings: works on their account only, read only unless
//   they made it "read and write"; what it changes shows as "by <key name>"
export async function POST({ request }) {
  let who = null;
  if (authorised(request)) {
    const owner = ownerId();
    if (owner == null) return json({ jsonrpc: '2.0', id: null, error: { code: -32002, message: 'No account yet' } }, { status: 503 });
    who = { user: owner, name: 'Alfred', canWrite: true };
  } else {
    const k = keyFor((request.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''));
    if (k) {
      if (!allow(`mcp:${k.id}`, 120, 60e3)) return json({ jsonrpc: '2.0', id: null, error: { code: -32029, message: 'Too many requests. Slow down a little.' } }, { status: 429 });
      who = { user: k.user_id, name: k.name, canWrite: k.scope === 'write' };
    }
  }
  if (!who) return json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Unauthorised' } }, { status: 401, headers: { 'www-authenticate': 'Bearer' } });
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 });
  }
  const msgs = Array.isArray(body) ? body : [body];
  if (msgs.length > 20) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'At most 20 messages at once' } }, { status: 400 });
  const replies = asUser(who.user, () => actor.run(who.name, () => msgs.map((m) => handleRpc(m, { canWrite: who.canWrite })).filter(Boolean)));
  // a callback logged (or changed) goes on the calendar too
  if (who.canWrite && msgs.some((m) => m?.method === 'tools/call'))
    await asUser(who.user, () => actor.run(who.name, () => syncCallbackEvents())).catch((e) => console.error('[callbacks]', e));
  if (!replies.length) return new Response(null, { status: 202 });
  return json(Array.isArray(body) ? replies : replies[0]);
}

// no server-to-client stream: tell clients to stick to POST
export const GET = () => new Response('Use POST', { status: 405, headers: { allow: 'POST' } });
export const DELETE = () => new Response(null, { status: 405, headers: { allow: 'POST' } });
