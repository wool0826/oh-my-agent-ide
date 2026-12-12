/**
 * The app's own MCP client for bots (T-0344, rules in shared/botMcp.ts): lists a server's tools for the Tools tab and
 * calls the tool of a watch whose source is `mcp`, with no model. One connection per use, closed after it. A command
 * server gets the environment a script gets (scriptEnv), never the app's own; errors and output hide the bot's secrets.
 * Also how a Worker session is given the servers (sessionConfig): a command server through main/mcpLaunch.ts.
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk';
import { MCP_TOOL_NAME, capText, distinctTools, mcpStatusOf, mcpText, serversKey, type McpSeen, type McpStatus, type McpTool, type ResolvedServer } from '../shared/botMcp';
import { scriptEnv, scrubSecrets } from '../shared/botWatch';
import type { BotServers } from './agents/session';

/** Pages of a tools list read, and tools kept: a server listing more shows the first ones. */
const LIST_PAGES = 5;
const TOOLS_KEEP = 200;
/** Characters of a command server's error output kept. */
const STDERR_KEEP = 4000;
/** How long closing a server may take before it is left to end on its own. */
const CLOSE_MS = 3000;

interface Use { cwd: string; timeoutMs: number; secrets: readonly string[] }

/** How one connection went: `value` when it did all it was asked. */
interface Done<T> { value?: T; timedOut: boolean; status: McpStatus; error: string | null; stderr: string; ms: number }

async function withServer<T>(s: ResolvedServer, o: Use, use: (c: Client) => Promise<T>): Promise<Done<T>> {
  const started = Date.now();
  const hide = (x: string) => scrubSecrets(x, o.secrets);
  let err = '';
  const client = new Client({ name: 'oh-my-agent-ide', version: '1.0.0' }, { capabilities: {} });
  const transport = s.type === 'stdio'
    ? new StdioClientTransport({ command: s.command, args: s.args, env: scriptEnv(process.env, s.env), cwd: o.cwd, stderr: 'pipe' })
    : new StreamableHTTPClientTransport(new URL(s.url), { requestInit: { headers: s.headers } });
  if (transport instanceof StdioClientTransport) transport.stderr?.on('data', (d: Buffer) => { err = (err + d.toString('utf8')).slice(-STDERR_KEEP * 2); });
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<'timeout'>((r) => { timer = setTimeout(() => r('timeout'), o.timeoutMs); });
  const done = (r: Omit<Done<T>, 'stderr' | 'ms'>): Done<T> => ({ ...r, stderr: hide(err).slice(-STDERR_KEEP), ms: Date.now() - started });
  try {
    const work = (async () => {
      await client.connect(transport, { timeout: o.timeoutMs });
      return { v: await use(client) };
    })();
    // The deadline won: what the connection does after it goes nowhere.
    work.catch(() => undefined);
    const r = await Promise.race([work, deadline]);
    if (r === 'timeout') return done({ timedOut: true, status: 'unreachable', error: `No answer in ${Math.round(o.timeoutMs / 1000)} s.` });
    return done({ value: r.v, timedOut: false, status: 'connected', error: null });
  } catch (e) {
    const x = e as { code?: unknown; message?: unknown; name?: unknown };
    return done({ timedOut: false, status: mcpStatusOf(x), error: hide(typeof x.message === 'string' ? x.message : String(e)).slice(0, 1000) });
  } finally {
    clearTimeout(timer);
    let wait: NodeJS.Timeout | undefined;
    await Promise.race([client.close().catch(() => undefined), new Promise((r) => { wait = setTimeout(r, CLOSE_MS); })]);
    clearTimeout(wait);
  }
}

async function listed(c: Client, timeout: number): Promise<McpTool[]> {
  const out: McpTool[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < LIST_PAGES && out.length < TOOLS_KEEP; i++) {
    const r = await c.listTools(cursor ? { cursor } : {}, { timeout });
    for (const x of r.tools) if (MCP_TOOL_NAME.test(x.name)) out.push({ name: x.name, read: x.annotations?.readOnlyHint === true });
    cursor = r.nextCursor;
    if (!cursor) break;
  }
  return distinctTools(out).slice(0, TOOLS_KEEP);
}

/** What a server answers now: its tools, or why it did not. */
export async function listServer(s: ResolvedServer, o: Use): Promise<McpSeen> {
  const r = await withServer(s, o, (c) => listed(c, o.timeoutMs));
  const at = new Date().toISOString();
  if (r.value) return { status: 'connected', tools: r.value, at };
  return { status: r.status, tools: [], at, error: r.error ?? undefined };
}

/** One call of a watch's tool, as a script's run reports it, with what the server listed on the way. */
export interface McpCall {
  seen: McpSeen;
  timedOut: boolean;
  ms: number;
  /** The tool is switched off for the bot: it was not called. */
  off: boolean;
  /** Why there is no output: the server or the tool failed. */
  error: string | null;
  stdout: string;
  bytes: number;
  truncated: boolean;
  stderr: string;
}

/** Lists the server's tools, then calls `tool` when `allowed` says it may be, its answer cut to `maxBytes`. */
export async function callTool(s: ResolvedServer, tool: string, args: Record<string, unknown>, o: Use & { maxBytes: number; allowed: (tools: McpTool[]) => boolean }): Promise<McpCall> {
  const got: { tools: McpTool[] | null } = { tools: null };
  const r = await withServer(s, o, async (c) => {
    const tools = await listed(c, o.timeoutMs);
    got.tools = tools;
    if (!o.allowed(tools)) return null;
    // An old server's answer (toolResult, no content) reads as having no parts.
    return mcpText(await c.callTool({ name: tool, arguments: args }, undefined, { timeout: o.timeoutMs }) as Parameters<typeof mcpText>[0]);
  });
  const at = new Date().toISOString();
  const seen: McpSeen = got.tools ? { status: 'connected', tools: got.tools, at } : { status: r.status, tools: [], at, error: r.error ?? undefined };
  const base = { seen, timedOut: r.timedOut, ms: r.ms, stderr: r.stderr, stdout: '', bytes: 0, truncated: false };
  if (r.value === null) return { ...base, off: true, error: null };
  if (!r.value) return { ...base, off: false, error: r.error };
  const hide = (x: string) => scrubSecrets(x, o.secrets);
  if (r.value.error) return { ...base, off: false, error: hide(r.value.text).slice(0, 1000) || 'The tool failed.' };
  // Hidden before the cut: a secret is never left in part at the edge.
  const cut = capText(hide(r.value.text), o.maxBytes);
  return { ...base, off: false, error: null, stdout: cut.text, bytes: cut.bytes, truncated: cut.truncated };
}

/** The folder of the built main script, where mcpLaunch.cjs is (out of the asar in a packaged app). */
const launcher = () => path.join(path.dirname(fileURLToPath(import.meta.url)), 'mcpLaunch.cjs').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

/**
 * The servers as a Worker session is given them, by session name. A command server starts through the launcher with
 * only a script's environment, so it never sees the account's sign-in Claude Code holds; its values reach Claude Code
 * in the initialize request, not on a command line (AgentSession).
 */
export function sessionConfig(servers: Readonly<Record<string, ResolvedServer>>): Record<string, McpServerConfig> {
  const out: Record<string, McpServerConfig> = {};
  for (const [name, s] of Object.entries(servers)) {
    if (s.type === 'http') { out[name] = { type: 'http', url: s.url, headers: s.headers }; continue; }
    const spec = Buffer.from(JSON.stringify({ command: s.command, args: s.args, env: scriptEnv(process.env, s.env) })).toString('base64');
    out[name] = { type: 'stdio', command: process.execPath, args: [launcher()], env: { ELECTRON_RUN_AS_NODE: '1', OMA_MCP_SPEC: spec } };
  }
  return out;
}

/** A bot's servers as a session takes them (botWatch.sessionServers), keyed by a hash: the key holds no secret. */
export function botServers(x: { servers: Record<string, ResolvedServer>; secrets: string[] } | null): BotServers | null {
  if (!x) return null;
  return { config: sessionConfig(x.servers), key: crypto.createHash('sha256').update(serversKey(x.servers)).digest('hex'), secrets: x.secrets };
}
