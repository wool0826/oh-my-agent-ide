// A stand-in MCP server for the bots e2e flows (T-0344): stdio, newline-delimited JSON-RPC, no network.
// It refuses to start a session unless DEMO_TOKEN starts with "good" (as a server that checks its credential does), lists three
// tools (one that writes, one bot.json does not list) and answers read_status with what DEMO_OUT holds, with the
// arguments it was given. MCP_STUB_LOG, when set, gets one line per call, so a flow sees what was called.
import fs from 'node:fs';
import readline from 'node:readline';

const TOOLS = [
  { name: 'read_status', description: 'Status.', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
  { name: 'write_note', description: 'Writes a note.', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } },
  { name: 'search', description: 'Search.', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
];

const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
const note = (line) => { if (process.env.MCP_STUB_LOG) fs.appendFileSync(process.env.MCP_STUB_LOG, `${line}\n`); };
const read = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return 'none'; } };

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return;
  if (m.method === 'initialize') {
    if (!process.env.DEMO_TOKEN?.startsWith('good')) return send({ id: m.id, error: { code: -32001, message: 'Unauthorized: invalid token' } });
    return send({ id: m.id, result: { protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'mcp-stub', version: '1.0.0' } } });
  }
  if (m.method === 'tools/list') return send({ id: m.id, result: { tools: TOOLS } });
  if (m.method === 'tools/call') {
    const { name, arguments: args = {} } = m.params ?? {};
    note(`${name} ${JSON.stringify(args)}`);
    if (name === 'read_status') return send({ id: m.id, result: { content: [{ type: 'text', text: JSON.stringify({ project: args.project ?? null, value: read(process.env.DEMO_OUT ?? ''), token: process.env.DEMO_TOKEN }) }] } });
    return send({ id: m.id, result: { content: [{ type: 'text', text: 'done' }] } });
  }
  if (m.method === 'ping') return send({ id: m.id, result: {} });
  send({ id: m.id, error: { code: -32601, message: `No method ${m.method}` } });
});
