import { TOOLS } from '$lib/server/mcp.js';

// The docs are public. The tool reference comes from the MCP server itself, so it always matches
// what's deployed.
export function load() {
  return {
    tools: TOOLS.map((t) => ({
      name: t.name,
      description: t.description,
      write: !!t.write,
      params: Object.entries(t.inputSchema?.properties || {}).map(([name, p]) => ({
        name,
        type: Array.isArray(p.type) ? p.type.join(' or ') : p.type || (p.properties ? 'object' : ''),
        required: (t.inputSchema?.required || []).includes(name),
        about: p.description || (p.enum ? `One of: ${p.enum.join(', ')}` : '')
      }))
    }))
  };
}
