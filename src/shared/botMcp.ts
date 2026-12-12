// A bot's MCP servers (T-0344): declared in its bot.json and approved with it, started for the sessions that do the
// bot's work (its analysis task and the tasks made for it) and, for a watch whose source is `mcp`, called by the app on
// the watch's timer with no model. Which of a server's tools the bot may use is the user's switch in its Tools tab.
// Pure: main connects (main/botMcp.ts) and keeps the switches and what each server last listed (BotWatch.mcp).

/** One server of bot.json's `mcpServers`: a program on the PATH (listed in `requires`), or a Streamable HTTP address. */
export interface McpServerDef {
  command?: string;
  args?: string[];
  /** Environment values the program gets; `${NAME}` is the value of the bot's secret NAME. */
  env?: Record<string, string>;
  url?: string;
  /** HTTP headers; `${NAME}` as in env. */
  headers?: Record<string, string>;
  /** The tools the bot means to use: on by default when the server says they only read. */
  tools: string[];
}

/** bot.json's `mcp`: the watch calls this tool instead of running a script. */
export interface McpWatch {
  server: string;
  tool: string;
  args: Record<string, unknown>;
}

/** Connected: it answered with its tools. signin: it refused the credentials (401, 403). unreachable: anything else. */
export type McpStatus = 'connected' | 'signin' | 'unreachable';

/** A tool as its server listed it: `read` when it says it changes nothing (readOnlyHint). */
export interface McpTool { name: string; read: boolean }

/** What a server last answered (kept in BotWatch.mcp; never a secret: errors are scrubbed first). */
export interface McpSeen { status: McpStatus; tools: McpTool[]; at: string; error?: string }

/** A server with its secrets filled in, as a session or the app's client starts it. */
export type ResolvedServer =
  | { type: 'stdio'; command: string; args: string[]; env: Record<string, string> }
  | { type: 'http'; url: string; headers: Record<string, string> };

export const MCP_SERVERS_MAX = 5;
export const MCP_TOOLS_MAX = 50;
/** A server's name: also its session name after `bot-`, and part of every tool name (mcp__bot-<name>__<tool>). */
export const MCP_SERVER_NAME = /^[a-z][a-z0-9-]{0,31}$/;
/** Names the app's own servers use, or Claude Code keeps for itself. */
export const MCP_RESERVED = new Set(['oma', 'board', 'ide']);
export const MCP_TOOL_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
/** `${NAME}` in an env, header or url value: a secret's value. */
export const SECRET_REF = /\$\{([A-Z][A-Z0-9_]{0,63})\}/g;

/** The session's name for a bot's server: never one of oma, board, a repository's .mcp.json servers or claude.ai connectors. */
export const SESSION_PREFIX = 'bot-';
export const sessionName = (server: string) => `${SESSION_PREFIX}${server}`;

/** A tool's name as Claude Code writes it in mcp__<server>__<tool>: other characters become "_". */
const toolKey = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_');

/**
 * A server's tools without those whose session names are the same (`a.b` and `a_b`): a call could not say which one it
 * is, so a switch could not hold. Each name once.
 */
export function distinctTools(tools: readonly McpTool[]): McpTool[] {
  const n = new Map<string, number>();
  for (const x of new Map(tools.map((t) => [t.name, t])).values()) n.set(toolKey(x.name), (n.get(toolKey(x.name)) ?? 0) + 1);
  const seen = new Set<string>();
  return tools.filter((x) => n.get(toolKey(x.name)) === 1 && !seen.has(x.name) && !!seen.add(x.name));
}

/** The names of the secrets a server's values use, each once. */
export function serverSecrets(def: McpServerDef): string[] {
  const texts = [def.url ?? '', ...Object.values(def.env ?? {}), ...Object.values(def.headers ?? {})];
  return [...new Set(texts.flatMap((v) => [...v.matchAll(SECRET_REF)].map((m) => m[1])))];
}

/** `${NAME}` replaced by its value; null when one has none. */
export function fillSecrets(text: string, values: Readonly<Record<string, string>>): string | null {
  let missing = false;
  const out = text.replace(SECRET_REF, (_, n: string) => {
    if (!(n in values)) { missing = true; return ''; }
    return values[n];
  });
  return missing ? null : out;
}

/** The server as it is started, its secrets filled in; null when one has no value (it is left out until it has). */
export function resolveServer(def: McpServerDef, values: Readonly<Record<string, string>>): ResolvedServer | null {
  const fill = (o: Record<string, string> | undefined) => {
    const r: Record<string, string> = {};
    for (const [k, v] of Object.entries(o ?? {})) {
      const f = fillSecrets(v, values);
      if (f === null) return null;
      r[k] = f;
    }
    return r;
  };
  if (def.url) {
    const url = fillSecrets(def.url, values);
    const headers = fill(def.headers);
    return url === null || !headers ? null : { type: 'http', url, headers };
  }
  const env = fill(def.env);
  return def.command && env ? { type: 'stdio', command: def.command, args: [...(def.args ?? [])], env } : null;
}

/**
 * Whether two definitions start the same program with the same arguments and env, or reach the same address with the
 * same headers: else its switches go (an env value can point the same program elsewhere). Values are compared as
 * written, so a secret's new value keeps them.
 */
export function sameEndpoint(a: McpServerDef, b: McpServerDef): boolean {
  const sorted = (o: Record<string, string> | undefined) => JSON.stringify(Object.entries(o ?? {}).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)));
  return (a.command ?? '') === (b.command ?? '') && JSON.stringify(a.args ?? []) === JSON.stringify(b.args ?? []) && (a.url ?? '') === (b.url ?? '')
    && sorted(a.env) === sorted(b.env) && sorted(a.headers) === sorted(b.headers);
}

/** What a server's row shows under its name before it is listed: its kind. */
export const serverKind = (def: McpServerDef): 'web' | 'command' => (def.url ? 'web' : 'command');

/**
 * Whether the bot may use a tool of its server: the user's switch when there is one; otherwise on only when bot.json
 * lists it and the server says it only reads. A tool not listed yet (never connected) is off.
 */
export function toolAllowed(def: Pick<McpServerDef, 'tools'>, seen: readonly McpTool[] | undefined, switches: Readonly<Record<string, boolean>> | undefined, tool: string): boolean {
  const s = switches?.[tool];
  if (typeof s === 'boolean') return s;
  return def.tools.includes(tool) && !!seen?.find((x) => x.name === tool)?.read;
}

/** A server's tools as it last listed them, each with its switch. */
export function serverTools(def: Pick<McpServerDef, 'tools'>, seen: readonly McpTool[] | undefined, switches: Readonly<Record<string, boolean>> | undefined): (McpTool & { on: boolean })[] {
  return (seen ?? []).map((x) => ({ ...x, on: toolAllowed(def, seen, switches, x.name) }));
}

/** The allowed tools of each server, by its name, as a session's tool calls are checked against them. */
export type AllowedTools = ReadonlyMap<string, ReadonlySet<string>>;

/**
 * A session's call of a bot server's tool (mcp__bot-<server>__<tool>): null when it may go on through the usual
 * permission path, or why it is refused. `allowed` is the current task's bot's (null: the task is no bot's). A tool of
 * any other server is not this rule's.
 */
export function botToolGate(toolName: string, allowed: AllowedTools | null): { deny: string } | null {
  const m = /^mcp__bot-([a-z][a-z0-9-]{0,31})__(.+)$/.exec(toolName);
  if (!m) return null;
  const tools = allowed?.get(m[1]);
  if (!tools) return { deny: `The MCP server ${m[1]} is not one of this task's bot.` };
  if (![...tools].some((t) => toolKey(t) === m[2])) return { deny: `${m[2]} is switched off for this bot (its Tools tab).` };
  return null;
}

/** The task whose bot's servers its session gets: a bot's task, but not a builder's (it writes code nobody approved yet). */
export function serverBot(task: { botId?: string | null; role?: string | null } | null | undefined): string | null {
  return task?.botId && task.role !== 'bot-builder' ? task.botId : null;
}

/** One key for a set of started servers: a session whose key changes ends between turns and resumes with the new set. */
export function serversKey(servers: Readonly<Record<string, ResolvedServer>>): string {
  return JSON.stringify(Object.keys(servers).sort().map((k) => [k, servers[k]]));
}

/** A live session takes a new set of servers only between turns: then it ends, and the next message resumes it with them. */
export function needsRestart(o: { live: boolean; busy: boolean; running: string; wanted: string }): boolean {
  return o.live && !o.busy && o.running !== o.wanted;
}

/** A server's status from how connecting or listing failed. */
export function mcpStatusOf(e: { code?: unknown; message?: unknown; name?: unknown }): McpStatus {
  if (e.code === 401 || e.code === 403 || e.name === 'UnauthorizedError') return 'signin';
  const msg = typeof e.message === 'string' ? e.message : '';
  return /\b(401|403)\b|unauthori[sz]ed|forbidden|invalid[_ ]token/i.test(msg) ? 'signin' : 'unreachable';
}

/**
 * A tool's answer as the watch's output: its structured content as JSON when it has some (so `ignore` paths work), else
 * its text parts, one per line. `error`: the tool said it failed.
 */
export function mcpText(r: { content?: unknown; structuredContent?: unknown; isError?: unknown }): { text: string; error: boolean } {
  const error = r.isError === true;
  if (!error && r.structuredContent && typeof r.structuredContent === 'object') return { text: JSON.stringify(r.structuredContent), error };
  const parts = Array.isArray(r.content) ? r.content : [];
  const text = parts.map((p: { type?: unknown; text?: unknown; resource?: { uri?: unknown; text?: unknown } }) => {
    if (p?.type === 'text' && typeof p.text === 'string') return p.text;
    if (p?.type === 'resource' && typeof p.resource?.text === 'string') return p.resource.text;
    return `[${typeof p?.type === 'string' ? p.type : 'part'}]`;
  }).join('\n');
  return { text, error };
}

/** `text` cut to `maxBytes` of UTF-8, with its full size. */
export function capText(text: string, maxBytes: number): { text: string; bytes: number; truncated: boolean } {
  const buf = new TextEncoder().encode(text);
  if (buf.length <= maxBytes) return { text, bytes: buf.length, truncated: false };
  // A character cut in two at the edge is dropped rather than shown as a replacement mark.
  const cut = new TextDecoder('utf-8', { fatal: false }).decode(buf.slice(0, maxBytes)).replace(/�$/, '');
  return { text: cut, bytes: buf.length, truncated: true };
}

/** A watch tool's arguments as one line: `project=web, query=is:unresolved` (objects and lists as JSON). */
export function argsLine(args: Readonly<Record<string, unknown>>): string {
  return Object.entries(args).map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`).join(', ');
}

/** The bot's servers and their allowed tools for its task's instructions: what it may call, by name. */
export function mcpToolNames(allowed: AllowedTools): string[] {
  return [...allowed].flatMap(([s, tools]) => [...tools].map((t) => `mcp__${sessionName(s)}__${toolKey(t)}`)).sort();
}
