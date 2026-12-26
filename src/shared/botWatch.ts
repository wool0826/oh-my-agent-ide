// A bot's script watch (T-0312): the approved script of a bot runs on a timer, its output is compared with what the
// last analysis saw, and only a change (or what the manifest asks for) is handed on to be analyzed the way the user's
// analysis guide says. Pure: main runs the script and keeps the files (main/botRunner.ts, main/botWatch.ts).

import { dayKey } from './automations';
import { MCP_RESERVED, MCP_SERVERS_MAX, MCP_SERVER_NAME, MCP_TOOLS_MAX, MCP_TOOL_NAME, SECRET_REF, type McpServerDef, type McpWatch } from './botMcp';
import type { Bot, BotWatch } from './types';

/* ---------- the manifest (bot.json) ---------- */

export type BotRuntime = 'node' | 'python' | 'pwsh' | 'bash';
/** changed: the output differs from what the last analysis saw; always: every run; flag: the output says "notify": true. */
export type AnalyzeWhen = 'changed' | 'always' | 'flag';
/** Who reads a change: a Worker task the app makes (no Dispatcher turn), or the Dispatcher as a bot run. */
export type Analyst = 'worker' | 'dispatcher';

export interface BotManifest {
  /** The script's file name in the package folder; '' when the watch's source is an MCP tool (`mcp`). */
  script: string;
  /** The MCP tool the watch calls instead of a script (T-0344); null for a script. */
  mcp: McpWatch | null;
  /** The bot's MCP servers, by name: its sessions get them, and `mcp` calls one of them (T-0344). */
  mcpServers: Record<string, McpServerDef>;
  runtime: BotRuntime;
  /** Minutes between runs. */
  every: number;
  timeoutSec: number;
  maxOutputKb: number;
  analyzeWhen: AnalyzeWhen;
  /** JSON paths left out of the comparison ("a.b", "*" for each item or key): times, counters. */
  ignore: string[];
  /** Names of the secrets the script reads from its environment; their values are kept by the app. */
  secrets: string[];
  /** Programs the script calls, looked up on the PATH before each run (T-0340): one not found fails the run as `cli`. */
  requires: string[];
  /** Plain environment values the script gets, approved with the package (no secrets: those are `secrets`). */
  env: Record<string, string>;
  /** The script calls gh: it gets the app's GitHub host setting. */
  github: boolean;
  analyst: Analyst;
  /** The analysis Worker's model id; '' for the Worker model in Settings. */
  model: string;
  maxAnalysesPerDay: number;
  cooldownMin: number;
}

/** File endings each runtime runs. */
export const RUNTIME_EXT: Record<BotRuntime, readonly string[]> = { node: ['.js', '.mjs', '.cjs'], python: ['.py'], pwsh: ['.ps1'], bash: ['.sh'] };

/** Whole-number fields: [lowest, highest, default (null: required)]. */
const NUMBERS = {
  every: [5, 1440, null],
  timeoutSec: [5, 600, 60],
  maxOutputKb: [1, 2048, 256],
  maxAnalysesPerDay: [1, 24, 6],
  cooldownMin: [0, 1440, 30],
} as const satisfies Record<string, readonly [number, number, number | null]>;

/** What a field is when bot.json leaves it out (the Script tab dims these, T-0343); `script` and `every` have none. */
export const MANIFEST_DEFAULTS: Readonly<Partial<BotManifest>> = {
  runtime: 'node', timeoutSec: NUMBERS.timeoutSec[2], maxOutputKb: NUMBERS.maxOutputKb[2], analyzeWhen: 'changed', ignore: [], secrets: [], requires: [], env: {},
  mcp: null, mcpServers: {}, github: false, analyst: 'worker', model: '', maxAnalysesPerDay: NUMBERS.maxAnalysesPerDay[2], cooldownMin: NUMBERS.cooldownMin[2],
};

/** The shortest interval between runs, in minutes. */
export const EVERY_MIN = NUMBERS.every[0];

export const IGNORE_MAX = 20;
export const SECRETS_MAX = 10;
export const REQUIRES_MAX = 10;
export const ENV_MAX = 20;
const ENV_VALUE_MAX = 1000;
/** An environment name the manifest may set: upper-case, as secrets. */
const ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
/** A program's name, no path: `gh`, `sentry-cli`, `python3.12`. */
const CLI_NAME = /^[A-Za-z0-9][\w.+-]{0,63}$/;
/** Names a secret cannot take: what the app sets itself, or what changes how a program starts. */
const RESERVED = /^(OMA_\w*|PATH|PATHEXT|HOME|USERPROFILE|TEMP|TMP|TMPDIR|SYSTEMROOT|WINDIR|COMSPEC|ELECTRON_\w*|NODE_OPTIONS|NODE_PATH|PYTHON\w*|LD_\w*|DYLD_\w*|GH_HOST)$/;
/** Plain env names refused as well: what a shell or git runs, what turns off TLS checks. */
const ENV_RESERVED = /^(BASH_ENV|ENV|SHELLOPTS|PS4|GIT_\w*|NODE_TLS_REJECT_UNAUTHORIZED|NODE_EXTRA_CA_CERTS|SSL_CERT_\w*)$/;
/** A plain env name that reads like a credential: it belongs in secrets, not in bot.json's text. */
const SECRET_LIKE = /(^|_)(TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY|ACCESS_KEY|AUTH)(_|$)/;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * The manifest as the app runs it, or what is wrong with it (said to the builder Worker, so in English, field first).
 * Numbers out of range are refused rather than clamped, so what was approved is what runs.
 */
export function checkManifest(raw: unknown): { manifest: BotManifest } | { error: string } {
  if (!isObj(raw)) return { error: 'bot.json: not a JSON object' };
  const runtime = (raw.runtime ?? 'node') as BotRuntime;
  if (!Object.hasOwn(RUNTIME_EXT, runtime)) return { error: 'runtime: one of node, python, pwsh, bash' };
  // The watch's source: a script, or an MCP tool the app calls (T-0344).
  const hasMcp = raw.mcp !== undefined && raw.mcp !== null;
  if (hasMcp && raw.script !== undefined) return { error: 'script, mcp: one source for the watch, not both' };
  const script = hasMcp ? '' : typeof raw.script === 'string' ? raw.script.trim() : '';
  if (!hasMcp) {
    // No characters Windows keeps out of file names: "a:b.js" is a hidden stream of "a" there, outside the approval's hash.
    if (!script || /[\\/:*?"<>|\0-\x1f]/.test(script) || script.startsWith('.') || script.length > 64) return { error: 'script: a file name in the bot folder, no path' };
    if (!RUNTIME_EXT[runtime].some((e) => script.toLowerCase().endsWith(e))) return { error: `script: a ${runtime} script ends in ${RUNTIME_EXT[runtime].join(', ')}` };
  }
  const nums: Partial<Record<keyof typeof NUMBERS, number>> = {};
  for (const [k, [lo, hi, def]] of Object.entries(NUMBERS) as [keyof typeof NUMBERS, readonly [number, number, number | null]][]) {
    const v = raw[k] ?? def;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) return { error: `${k}: a whole number from ${lo} to ${hi}` };
    nums[k] = v;
  }
  const when = raw.analyzeWhen ?? 'changed';
  if (when !== 'changed' && when !== 'always' && when !== 'flag') return { error: 'analyzeWhen: changed, always or flag' };
  const analyst = raw.analyst ?? 'worker';
  if (analyst !== 'worker' && analyst !== 'dispatcher') return { error: 'analyst: worker or dispatcher' };
  const ignore = raw.ignore ?? [];
  if (!Array.isArray(ignore) || ignore.length > IGNORE_MAX || !ignore.every((p) => typeof p === 'string' && /^[^.\s]+(\.[^.\s]+)*$/.test(p))) {
    return { error: `ignore: up to ${IGNORE_MAX} paths like "a.b" or "items.*.age"` };
  }
  const secrets = raw.secrets ?? [];
  if (!Array.isArray(secrets) || secrets.length > SECRETS_MAX || !secrets.every((s) => typeof s === 'string' && ENV_NAME.test(s) && !RESERVED.test(s))) {
    return { error: `secrets: up to ${SECRETS_MAX} upper-case environment names, not PATH, HOME, OMA_… or other names the system uses` };
  }
  if (new Set(secrets).size !== secrets.length) return { error: 'secrets: each name once' };
  const requires = raw.requires ?? [];
  if (!Array.isArray(requires) || requires.length > REQUIRES_MAX || !requires.every((s) => typeof s === 'string' && CLI_NAME.test(s))) {
    return { error: `requires: up to ${REQUIRES_MAX} program names, no path ("gh", "sentry-cli")` };
  }
  if (new Set(requires).size !== requires.length) return { error: 'requires: each name once' };
  const env = raw.env ?? {};
  if (!isObj(env) || Object.keys(env).length > ENV_MAX) return { error: `env: an object of up to ${ENV_MAX} names and values` };
  for (const [k, v] of Object.entries(env)) {
    if (!ENV_NAME.test(k) || RESERVED.test(k) || ENV_RESERVED.test(k)) return { error: `env: ${k} is not an upper-case environment name the app lets a script set` };
    if (secrets.includes(k) || SECRET_LIKE.test(k)) return { error: `env: ${k} is a secret; keep it in secrets only` };
    if (typeof v !== 'string' || v.length > ENV_VALUE_MAX || /[\0\r\n]/.test(v)) return { error: `env: ${k} needs a one-line text value of up to ${ENV_VALUE_MAX} characters` };
  }
  const model = raw.model ?? '';
  if (typeof model !== 'string' || !/^[\w.:[\]-]{0,80}$/.test(model)) return { error: 'model: a model id or ""' };
  if (raw.github !== undefined && typeof raw.github !== 'boolean') return { error: 'github: true or false' };
  const servers = checkServers(raw.mcpServers ?? {}, secrets as string[], requires as string[]);
  if ('error' in servers) return servers;
  const watch = hasMcp ? checkWatch(raw.mcp, servers.servers) : { watch: null };
  if ('error' in watch) return watch;
  return {
    manifest: {
      script, mcp: watch.watch, mcpServers: servers.servers, runtime, every: nums.every!, timeoutSec: nums.timeoutSec!, maxOutputKb: nums.maxOutputKb!, analyzeWhen: when, ignore: ignore as string[],
      secrets: secrets as string[], requires: requires as string[], env: env as Record<string, string>, github: raw.github === true, analyst, model, maxAnalysesPerDay: nums.maxAnalysesPerDay!, cooldownMin: nums.cooldownMin!,
    },
  };
}

const ONE_LINE = /[\0\r\n]/;
/** A header that carries a credential: its value comes from a secret, never bot.json's text. */
const AUTH_HEADER = /^(authorization|proxy-authorization|cookie)$|token|secret|api-?key|auth|password/i;
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const ARGS_MAX = 20;
const WATCH_ARGS_MAX = 4000;
const refs = (v: string) => [...v.matchAll(SECRET_REF)].map((m) => m[1]);

/**
 * bot.json's `mcpServers` (T-0344). A command is a program listed in `requires` (the PATH check covers it); an address
 * is https (http only on this PC). Credentials come from the bot's secrets as `${NAME}`: an env name or header that
 * reads like one must use a secret, and args never carry one (other programs see a process's arguments).
 */
function checkServers(raw: unknown, secrets: readonly string[], requires: readonly string[]): { servers: Record<string, McpServerDef> } | { error: string } {
  if (!isObj(raw) || Object.keys(raw).length > MCP_SERVERS_MAX) return { error: `mcpServers: an object of up to ${MCP_SERVERS_MAX} servers by name` };
  const servers: Record<string, McpServerDef> = {};
  for (const [name, s] of Object.entries(raw)) {
    const at = `mcpServers.${name}`;
    if (!MCP_SERVER_NAME.test(name) || MCP_RESERVED.has(name)) return { error: `mcpServers: ${name} is not a server name (a-z, 0-9 and "-"; not oma, board or ide)` };
    if (!isObj(s)) return { error: `${at}: an object with command or url` };
    const tools = s.tools ?? [];
    if (!Array.isArray(tools) || tools.length > MCP_TOOLS_MAX || !tools.every((x) => typeof x === 'string' && MCP_TOOL_NAME.test(x))) return { error: `${at}.tools: up to ${MCP_TOOLS_MAX} names of the tools the bot uses` };
    if (new Set(tools).size !== tools.length) return { error: `${at}.tools: each name once` };
    if ((s.command === undefined) === (s.url === undefined)) return { error: `${at}: command or url, one of them` };
    const unknownRef = (v: string) => refs(v).find((n) => !secrets.includes(n));
    const def: McpServerDef = { tools: tools as string[] };
    if (s.command !== undefined) {
      if (s.headers !== undefined) return { error: `${at}.headers: only with url` };
      if (typeof s.command !== 'string' || !CLI_NAME.test(s.command)) return { error: `${at}.command: a program name, no path ("npx", "uvx")` };
      if (!requires.includes(s.command)) return { error: `${at}.command: list ${s.command} in requires` };
      const args = s.args ?? [];
      if (!Array.isArray(args) || args.length > ARGS_MAX || !args.every((a) => typeof a === 'string' && a.length <= 500 && !ONE_LINE.test(a))) return { error: `${at}.args: up to ${ARGS_MAX} one-line arguments` };
      if (args.some((a) => refs(a as string).length)) return { error: `${at}.args: a secret goes in env, not in args` };
      const env = s.env ?? {};
      if (!isObj(env) || Object.keys(env).length > ENV_MAX) return { error: `${at}.env: an object of up to ${ENV_MAX} names and values` };
      for (const [k, v] of Object.entries(env)) {
        if (!ENV_NAME.test(k) || RESERVED.test(k) || ENV_RESERVED.test(k)) return { error: `${at}.env: ${k} is not an upper-case environment name the app lets a server get` };
        if (typeof v !== 'string' || v.length > ENV_VALUE_MAX || ONE_LINE.test(v)) return { error: `${at}.env: ${k} needs a one-line text value of up to ${ENV_VALUE_MAX} characters` };
        const bad = unknownRef(v);
        if (bad) return { error: `${at}.env: \${${bad}} is not in secrets` };
        if ((SECRET_LIKE.test(k) || secrets.includes(k)) && !refs(v).length) return { error: `${at}.env: ${k} is a secret; set it as "\${NAME}" of one in secrets` };
      }
      Object.assign(def, { command: s.command, args, env });
    } else {
      if (s.args !== undefined || s.env !== undefined) return { error: `${at}: args and env only with command` };
      const url = s.url;
      const urlErr = { error: `${at}.url: an https address (http only on localhost), no user or password in it` };
      if (typeof url !== 'string' || url.length > 500 || ONE_LINE.test(url)) return urlErr;
      const bad = unknownRef(url);
      if (bad) return { error: `${at}.url: \${${bad}} is not in secrets` };
      let u: URL;
      try { u = new URL(url.replace(SECRET_REF, 'x')); } catch { return urlErr; }
      if (!(u.protocol === 'https:' || (u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname))) || u.username || u.password) return urlErr;
      const headers = s.headers ?? {};
      if (!isObj(headers) || Object.keys(headers).length > ENV_MAX) return { error: `${at}.headers: an object of up to ${ENV_MAX} names and values` };
      for (const [k, v] of Object.entries(headers)) {
        if (!HEADER_NAME.test(k)) return { error: `${at}.headers: ${k} is not a header name` };
        if (typeof v !== 'string' || v.length > 2000 || ONE_LINE.test(v)) return { error: `${at}.headers: ${k} needs a one-line text value` };
        const badH = unknownRef(v);
        if (badH) return { error: `${at}.headers: \${${badH}} is not in secrets` };
        if (AUTH_HEADER.test(k) && !refs(v).length) return { error: `${at}.headers: ${k} carries a credential; set it from a secret, as "Bearer \${NAME}"` };
      }
      Object.assign(def, { url, headers });
    }
    servers[name] = def;
  }
  return { servers };
}

/** bot.json's `mcp` (T-0344): a tool of one of its servers that bot.json lists for it, and its arguments. */
function checkWatch(raw: unknown, servers: Record<string, McpServerDef>): { watch: McpWatch } | { error: string } {
  if (!isObj(raw)) return { error: 'mcp: an object with server, tool and args' };
  const { server, tool } = raw;
  const args = raw.args ?? {};
  if (typeof server !== 'string' || !Object.hasOwn(servers, server)) return { error: 'mcp.server: the name of one of mcpServers' };
  if (typeof tool !== 'string' || !MCP_TOOL_NAME.test(tool)) return { error: 'mcp.tool: a tool name' };
  if (!servers[server].tools.includes(tool)) return { error: `mcp.tool: list ${tool} in mcpServers.${server}.tools` };
  if (!isObj(args) || JSON.stringify(args).length > WATCH_ARGS_MAX) return { error: `mcp.args: an object of up to ${WATCH_ARGS_MAX} characters as JSON` };
  return { watch: { server, tool, args } };
}

/* ---------- comparing outputs ---------- */

function drop(v: unknown, path: readonly string[]): unknown {
  if (!path.length) return v;
  const [head, ...rest] = path;
  if (Array.isArray(v)) {
    if (head !== '*') return v;
    return rest.length ? v.map((x) => drop(x, rest)) : [];
  }
  if (!isObj(v)) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if (head !== '*' && k !== head) out[k] = x;
    else if (rest.length) out[k] = drop(x, rest);
  }
  return out;
}

function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (!isObj(v)) return v;
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])]));
}

/**
 * The output as it is compared: JSON without the ignored paths, keys sorted, one value a line (so a line diff says
 * what changed); other text with Windows line ends, trailing spaces and blank lines at the end taken off. `json` is
 * the parsed output, undefined for text.
 */
export function normalizeOutput(text: string, ignore: readonly string[] = []): { text: string; json: unknown } {
  const t = text.replace(/^\uFEFF/, '').trim();
  if (/^[[{]/.test(t)) {
    try {
      let v: unknown = JSON.parse(t);
      for (const p of ignore) v = drop(v, p.split('.'));
      return { text: JSON.stringify(sorted(v), null, 2), json: v };
    } catch { /* not JSON after all: compared as text */ }
  }
  return { text: t.split(/\r?\n/).map((l) => l.trimEnd()).join('\n'), json: undefined };
}

/** The output asks to be looked at: a JSON object with "notify": true. */
export const flagged = (json: unknown) => isObj(json) && json.notify === true;

/**
 * Whether this run's output goes on to be analyzed, before the day's limit and the cooldown (analysisGate). The
 * first run only sets what later runs are compared with. `base`: the output's hash at the last analysis; `pending`:
 * a flagged output still waits for the gate.
 */
export function shouldAnalyze(when: AnalyzeWhen, r: { base: string | null | undefined; hash: string; flag: boolean; pending?: boolean }): boolean {
  if (!r.base) return false;
  if (when === 'always') return true;
  if (when === 'flag') return r.flag || !!r.pending;
  return r.hash !== r.base;
}

export type Gate = 'go' | 'cooldown' | 'cap';

/** Whether an analysis may start now: under the day's limit, and the cooldown since the last one passed. */
export function analysisGate(w: Pick<BotWatch, 'analyses' | 'lastAnalysisAt'>, m: Pick<BotManifest, 'maxAnalysesPerDay' | 'cooldownMin'>, now: Date): Gate {
  if (analysesToday(w, now) >= m.maxAnalysesPerDay) return 'cap';
  const last = w.lastAnalysisAt ? Date.parse(w.lastAnalysisAt) : NaN;
  if (Number.isFinite(last) && now.getTime() - last < m.cooldownMin * 60_000) return 'cooldown';
  return 'go';
}

/** Analyses the watch started today. */
export function analysesToday(w: Pick<BotWatch, 'analyses'>, now: Date): number {
  return w.analyses?.day === dayKey(now) ? w.analyses.n : 0;
}

/** The day's analysis count with one more. */
export function countAnalysis(w: Pick<BotWatch, 'analyses'>, now: Date): { day: string; n: number } {
  const day = dayKey(now);
  return { day, n: (w.analyses?.day === day ? w.analyses.n : 0) + 1 };
}

/**
 * What changed between two normalized outputs, line by line: "- " for a line only the old one has, "+ " for one only
 * the new one has, in their order (counted, so a repeated line is matched as often as both have it). At most `max`
 * characters; the rest is counted on a last line.
 */
export function lineDiff(before: string, after: string, max = 16_000): string {
  const a = before ? before.split('\n') : [];
  const b = after ? after.split('\n') : [];
  const count = (xs: string[]) => { const m = new Map<string, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return m; };
  const only = (xs: string[], other: Map<string, number>, mark: string) => {
    const left = new Map(other);
    const out: string[] = [];
    for (const x of xs) {
      const n = left.get(x) ?? 0;
      if (n > 0) left.set(x, n - 1);
      else out.push(`${mark} ${x}`);
    }
    return out;
  };
  const lines = [...only(a, count(b), '-'), ...only(b, count(a), '+')];
  let size = 0;
  for (let i = 0; i < lines.length; i++) {
    size += lines[i].length + 1;
    if (size > max) return [...lines.slice(0, i), `… ${lines.length - i} more lines`].join('\n');
  }
  return lines.join('\n');
}

/* ---------- running the script ---------- */

/** The secrets' values as `***` wherever they show: output, errors, history, prompts. Values under 4 characters are left (they would hide ordinary words). */
export function scrubSecrets(text: string, values: readonly string[]): string {
  let out = text;
  for (const v of allForms(values).sort((x, y) => y.length - x.length)) out = out.split(v).join('***');
  return out;
}

/** A backslash, "u" and four hex digits for each UTF-16 unit of `c`, as JSON writers escape it. */
const uEscape = (c: string) => Array.from({ length: c.length }, (_, i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join('');

/**
 * The ways a secret's value shows in a script's output (T-0321): as it is, and as JSON writes it inside a string:
 * quotes, backslashes and control characters escaped (JSON.stringify), non-ASCII escaped (Python's json.dumps), and
 * <, >, & and ' escaped (PowerShell's ConvertTo-Json). One parse of the output turns each back into the value.
 */
export function secretForms(v: string): string[] {
  const json = JSON.stringify(v).slice(1, -1);
  const ascii = json.replace(/[\u0080-￿]/g, uEscape);
  const html = (s: string) => s.replace(/[<>&']/g, uEscape);
  return [...new Set([v, json, ascii, html(json), html(ascii)])];
}

/** Every form of the secrets long enough to hide (a shorter one would hide ordinary text). */
const allForms = (values: readonly string[]) => [...new Set(values.filter((x) => x.length >= 4).flatMap(secretForms))];

/** The longest hidden form of a secret in UTF-8 bytes: how much more than its cap a stream keeps, so no secret is cut before it is hidden. */
export function secretMargin(values: readonly string[]): number {
  const enc = new TextEncoder();
  return Math.max(0, ...allForms(values).map((v) => enc.encode(v).length));
}

/**
 * A stream kept only in part (its first or last bytes, plus `secretMargin`), with its secrets hidden. A secret cut at
 * the kept part's edge leaves a piece no exact match finds, so after hiding, `secretMargin` characters go from that edge.
 */
export function scrubPart(text: string, values: readonly string[], cut: 'start' | 'end' | null): string {
  const out = scrubSecrets(text, values);
  const margin = secretMargin(values);
  if (!cut || !margin) return out;
  return cut === 'start' ? out.slice(margin) : out.slice(0, Math.max(0, out.length - margin));
}

/** The environment names a script keeps from the app's: what programs need to start, find files and reach the network. */
const ENV_KEEP = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'SYSTEMDRIVE', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
  'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'COMMONPROGRAMFILES', 'LANG', 'LANGUAGE',
  'LC_ALL', 'LC_CTYPE', 'TZ', 'USER', 'USERNAME', 'LOGNAME', 'SHELL', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'XDG_RUNTIME_DIR',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY', 'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS',
]);

/**
 * A script's environment: only the allowed names of the app's own (no API keys or tokens the app holds), then what
 * the run adds (the manifest's env values, its secrets, OMA_STATE, OMA_PREV, the runtime's switch). Names are matched without case, as Windows does.
 */
export function scriptEnv(parent: Readonly<Record<string, string | undefined>>, add: Readonly<Record<string, string>>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(parent)) if (v !== undefined && ENV_KEEP.has(k.toUpperCase())) env[k] = v;
  return { ...env, ...add };
}

/**
 * How a runtime starts a script: node is the app's own Electron run as Node (nothing to install); the others are
 * looked up on the PATH. No shell in between.
 */
export function runtimeCommand(runtime: BotRuntime, script: string, o: { execPath: string; platform: string; pwsh: string | null }): { cmd: string; args: string[]; env: Record<string, string> } {
  switch (runtime) {
    case 'node': return { cmd: o.execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: '1' } };
    case 'python': return { cmd: o.platform === 'win32' ? 'python' : 'python3', args: [script], env: { PYTHONIOENCODING: 'utf-8' } };
    case 'pwsh': return { cmd: o.pwsh ?? (o.platform === 'win32' ? 'powershell.exe' : 'pwsh'), args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], env: {} };
    case 'bash': return { cmd: 'bash', args: [script], env: {} };
  }
}

/**
 * Where a required program could be, in the PATH's order (T-0340): each folder of `path` with the name, and on Windows
 * with each PATHEXT ending too (a name that already has one is tried as it is first). Main keeps the first that exists.
 */
export function cliCandidates(name: string, o: { path: string; pathext: string; platform: string }): string[] {
  const win = o.platform === 'win32';
  const sep = win ? '\\' : '/';
  const dirs = o.path.split(win ? ';' : ':').map((d) => d.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean);
  const exts = win ? (o.pathext || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase()) : [];
  const own = win && exts.some((e) => name.toLowerCase().endsWith(e));
  const names = win ? [...(own ? [name] : []), ...exts.map((e) => name + e)] : [name];
  return dirs.flatMap((d) => names.map((n) => (d.endsWith(sep) ? d + n : d + sep + n)));
}

/** The value of `name` in an environment, matched without case on Windows ("Path"). */
export function envValue(env: Readonly<Record<string, string | undefined>>, name: string, platform: string): string {
  if (platform !== 'win32') return env[name] ?? '';
  const k = Object.keys(env).find((x) => x.toUpperCase() === name.toUpperCase());
  return (k && env[k]) || '';
}

/* ---------- failures and history ---------- */

/** Failed runs in a row from which the bot shows an error. */
export const FAILS_ERROR = 3;
const BACKOFF_MAX = 60 * 60_000;

/** When the next run comes after one ends: `every` minutes, doubled for each failure in a row up to an hour (never sooner than `every`). */
export function nextWatchRun(every: number, fails: number, now: Date): string {
  const base = every * 60_000;
  return new Date(now.getTime() + Math.max(base, Math.min(base * 2 ** fails, BACKOFF_MAX))).toISOString();
}

/** Scripts that run at once, timer runs, Run now and dry runs together (T-0321). */
export const AT_ONCE = 2;

/** The script waits for the user to set it up: a secret has no value (T-0339) or a program it requires is not installed (T-0647). */
export function needsSetup(w: Pick<BotWatch, 'missing' | 'noCli'>): boolean {
  return !!(w.missing?.length || w.noCli?.length);
}

/** When the script runs next once its programs were looked for (`noCli`: not found): now that the last missing one is there, else as it was. */
export function runAfterSetup(w: Pick<BotWatch, 'noCli' | 'nextRunAt'>, noCli: readonly string[], now: Date): string | null {
  return w.noCli?.length && !noCli.length ? now.toISOString() : w.nextRunAt;
}

/**
 * The bots whose watch starts now, in the free slots: due, not paused or blocked, nothing left to set up (needsSetup),
 * not running, the longest overdue first, so two short timers never keep a third bot waiting.
 */
export function dueWatches(bots: readonly Pick<Bot, 'id' | 'paused' | 'watch'>[], now: Date, running: ReadonlySet<string>, free: number): string[] {
  return bots
    .filter((b) => b.watch && !b.paused && !b.watch.blocked && !needsSetup(b.watch) && b.watch.nextRunAt && Date.parse(b.watch.nextRunAt) <= now.getTime() && !running.has(b.id))
    .sort((a, b) => Date.parse(a.watch!.nextRunAt!) - Date.parse(b.watch!.nextRunAt!))
    .slice(0, Math.max(0, free))
    .map((b) => b.id);
}

/** The secrets of `names` that have no value among `kept` (T-0339), in the manifest's order. */
export function missingSecrets(names: readonly string[], kept: readonly string[]): string[] {
  const have = new Set(kept);
  return names.filter((n) => !have.has(n));
}

/** Why a run did not give an output to compare. `io`: the bot's own files could not be read or written. */
export type WatchError = 'changed' | 'manifest' | 'secret' | 'cli' | 'spawn' | 'exit' | 'timeout' | 'io' | 'mcp';

/** One line of a bot's runs.jsonl. `analysis`: the task made for it, 'dispatcher', or null. */
export interface WatchRun {
  at: string;
  ms: number;
  exit: number | null;
  timedOut: boolean;
  bytes: number;
  truncated: boolean;
  hash: string | null;
  changed: boolean;
  analysis: string | null;
  pending: boolean;
  error: WatchError | null;
  /** The end of the script's error output (or what went wrong before it ran), secrets hidden. */
  stderr: string;
  /** Lines added and removed against what the last analysis saw, when `changed`. */
  diff?: { add: number; del: number };
  /** Why a finding was not analyzed yet: the cooldown or the day's limit. */
  held?: 'cooldown' | 'cap';
  /** The required programs not found on the PATH, when `error` is `cli` (T-0340). */
  cli?: string[];
}

export const RUNS_KEEP = 500;
const RUNS_DAYS = 7;

/** Lines of runs.jsonl to keep once there are too many: the last RUNS_KEEP of the past week. Null: nothing to trim yet. */
export function trimRuns(lines: readonly string[], now: Date): string[] | null {
  if (lines.length <= RUNS_KEEP + 100) return null;
  const since = now.getTime() - RUNS_DAYS * 86_400_000;
  return lines.slice(-RUNS_KEEP).filter((l) => {
    try { return Date.parse((JSON.parse(l) as WatchRun).at) >= since; } catch { return false; }
  });
}

/**
 * What the bot's dot shows for its watch: its files changed since approval, it is not set up (needsSetup; it does not
 * run, so it is not failing), or it keeps failing. Null when fine.
 */
export function watchTrouble(w: Pick<BotWatch, 'blocked' | 'fails' | 'missing' | 'noCli'> | undefined): 'approval' | 'setup' | 'error' | null {
  if (!w) return null;
  if (w.blocked) return 'approval';
  if (needsSetup(w)) return 'setup';
  return (w.fails ?? 0) >= FAILS_ERROR ? 'error' : null;
}

/* ---------- the analysis ---------- */

export interface AnalysisInput {
  bot: Pick<Bot, 'name' | 'repo' | 'job'>;
  /** analyze.md: how the user wants the data read. */
  guide: string;
  diff: string;
  /** The whole output of this run, and the one the last analysis saw. */
  outFile: string;
  baseFile: string;
  memory: string;
  why: AnalyzeWhen;
  truncated: boolean;
  /** The bot's MCP tools the analysis session may call (T-0344), as the session names them. */
  mcpTools?: readonly string[];
}

/** The instructions of the Worker task that analyzes a change (in English, as the app's other instructions to the model). */
export function analysisPrompt(x: AnalysisInput): string {
  const why = x.why === 'changed' ? 'Its output changed since the last analysis.' : x.why === 'flag' ? 'Its output asked to be looked at ("notify": true).' : 'It is analyzed after every run.';
  return [
    `[Bot: ${x.bot.name}] The bot's watch ran. ${why} Analyze it as the guide below says: the user wrote it to say how they want this data read.`,
    `Repository: ${x.bot.repo || '(none)'}`,
    `Job:\n${x.bot.job.trim() || '(none)'}`,
    `Analysis guide (analyze.md):\n${x.guide.trim() || '(none: report what changed and whether it needs the user)'}`,
    `What changed since the last analysis ("-" a line only before, "+" a line only now):\n${x.diff.trim() || '(no line changed)'}`,
    `The whole output is in ${x.outFile}${x.truncated ? ' (cut at the size limit)' : ''}; the output the last analysis saw is in ${x.baseFile}. Read them when the lines above are not enough.`,
    `Memory (bots/${x.bot.name}.md):\n${x.memory.trim() || '(empty)'}`,
    ...(x.mcpTools?.length ? [`The bot's MCP tools you may call: ${x.mcpTools.join(', ')}. The bot's other tools are switched off.`] : []),
    `Report what matters in a few lines. Change no code yourself: when something must be fixed, ask the Dispatcher with tell_dispatcher (kind "request") to hand it to a Worker for the bot "${x.bot.name}".`,
  ].join('\n\n');
}

/** What the Dispatcher hears after the bot's note when the bot's analyst is the Dispatcher. */
export function watchNote(x: Pick<AnalysisInput, 'guide' | 'diff' | 'outFile' | 'why'>): string {
  return [
    `Its watch found something to analyze (${x.why}). Analysis guide (analyze.md):\n${x.guide.trim() || '(none)'}`,
    `What changed:\n${x.diff.trim() || '(no line changed)'}`,
    `The whole output is in ${x.outFile}.`,
  ].join('\n');
}
