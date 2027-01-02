/* The Model Context Protocol, as much of it as yootri needs: JSON-RPC over one
   HTTP POST, tools only, no sessions and no streaming. Pure; worker.js owns HTTP. */

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/**
 * Answer one JSON-RPC message. Returns null for a notification, which gets no reply.
 * `tools` is `[{ name, description, inputSchema, run(args) }]`. A tool that throws
 * comes back as a tool error the model can read and correct, never a broken reply.
 */
export async function handleMessage(msg, { tools, info, instructions }) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return fail(msg?.id, -32600, 'Not a JSON-RPC 2.0 request.');
  }
  if (msg.id === undefined) return null;
  const { id, method, params = {} } = msg;
  if (method === 'initialize') {
    return ok(id, {
      protocolVersion: VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: info,
      ...(instructions ? { instructions } : {}),
    });
  }
  if (method === 'ping') return ok(id, {});
  if (method === 'tools/list') {
    return ok(id, { tools: tools.map(({ run, ...def }) => def) });
  }
  if (method === 'tools/call') {
    const tool = tools.find((t) => t.name === params?.name);
    if (!tool) return fail(id, -32602, `There is no tool called ${String(params?.name)}.`);
    try {
      const out = await tool.run(params.arguments ?? {});
      const text = typeof out === 'string' ? out : JSON.stringify(out);
      return ok(id, { content: [{ type: 'text', text }] });
    } catch (e) {
      return ok(id, { content: [{ type: 'text', text: e.message }], isError: true });
    }
  }
  return fail(id, -32601, `${method} is not supported.`);
}
