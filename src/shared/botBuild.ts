// Bot builder (T-0315): what a builder task is told, how its proposal is checked, and what the approval card shows.
// main/botBuild.ts runs it; renderer/ui/botCard.ts draws the card.

import { botNameError, cleanBotName } from './bots';
import { MANIFEST_DEFAULTS, type BotManifest } from './botWatch';
import { argsLine } from './botMcp';
import type { Say } from './askWhy';
import { modelLabel } from './models';
import type { Key } from './i18n';
import type { Bot, BotProposalRow, Task } from './types';

/** The builder's dry run as a permission card names it: it runs code nobody approved yet, so it asks (T-0321). */
export const BOT_DRY_RUN_TOOL = 'mcp__oma__bot_dry_run';

/** Characters of each file a card keeps, before and after; a proposal with a longer file is refused, not cut. */
export const BOT_FILE_MAX = 20_000;
/** Lines past which a file's diff is shown as all removed and all added. */
const DIFF_LINES_MAX = 600;

/** The manifest fields the card lists, in its order. */
export const PROPOSAL_KEYS = ['script', 'mcp', 'runtime', 'mcpServers', 'requires', 'env', 'every', 'timeoutSec', 'maxOutputKb', 'analyzeWhen', 'ignore', 'secrets', 'analyst', 'model', 'maxAnalysesPerDay', 'cooldownMin', 'github'] as const;
export type ProposalKey = typeof PROPOSAL_KEYS[number];

/**
 * The Script tab's settings (T-0343): how the script runs and how its output is analysed, a box each. What it may
 * reach (programs, env values, secrets) is the Tools tab's.
 */
export const SETTING_BOXES = {
  run: ['script', 'runtime', 'every', 'timeoutSec', 'maxOutputKb', 'github'],
  analysis: ['analyzeWhen', 'ignore', 'analyst', 'model', 'maxAnalysesPerDay', 'cooldownMin'],
} as const satisfies Record<string, readonly ProposalKey[]>;
export const TOOL_KEYS = ['requires', 'env', 'secrets', 'mcpServers'] as const satisfies readonly ProposalKey[];

/** The Run box of a watch whose source is an MCP tool (T-0344): its server, tool and arguments in place of script and runtime. */
export const MCP_RUN_ROWS = ['source', 'tool', 'args', 'every', 'timeoutSec', 'maxOutputKb', 'github'] as const;
export type RunRow = typeof SETTING_BOXES.run[number] | typeof MCP_RUN_ROWS[number];

/** The Run box's rows for the manifest's source. */
export const runRows = (m: Pick<BotManifest, 'mcp'>): readonly RunRow[] => (m.mcp ? MCP_RUN_ROWS : SETTING_BOXES.run);

/** A Run box row's value before units: an MCP watch's source, tool and arguments, else the field's (manifestValue). */
export function runValue(m: BotManifest, key: RunRow): string {
  if (key === 'source') return m.mcp ? `MCP · ${m.mcp.server}` : 'Script';
  if (key === 'tool') return m.mcp?.tool ?? '';
  if (key === 'args') return m.mcp ? argsLine(m.mcp.args) : '';
  return manifestValue(m, key);
}

/** The field is what bot.json gets when it leaves it out: the Script tab shows it dimmed (T-0343). */
export function isDefaultSetting(m: BotManifest, key: ProposalKey | RunRow): boolean {
  if (key === 'source' || key === 'tool' || key === 'args') return false;
  const d = MANIFEST_DEFAULTS[key];
  return d !== undefined && JSON.stringify(m[key]) === JSON.stringify(d);
}

/** A manifest field as the card shows it, before units and words: numbers as digits, lists joined. */
export function manifestValue(m: BotManifest, key: ProposalKey): string {
  switch (key) {
    case 'ignore': return m.ignore.join(', ');
    case 'secrets': return m.secrets.join(', ');
    // Older manifests read before T-0340 have neither.
    case 'requires': return (m.requires ?? []).join(', ');
    // Names with their values: a changed value is a change to approve (T-0340).
    case 'env': return Object.entries(m.env ?? {}).map(([k, v]) => `${k}=${v}`).join(', ');
    case 'model': return m.model;
    case 'github': return m.github ? 'on' : 'off';
    // T-0344; manifests read before it have neither.
    case 'mcp': return m.mcp ? [m.mcp.server, m.mcp.tool, argsLine(m.mcp.args)].filter(Boolean).join(' · ') : '';
    // What runs (the command line or the address) and the tools it is meant for: each is a change to approve.
    // Its env and header values too: which secret goes to which program or address.
    case 'mcpServers': return Object.entries(m.mcpServers ?? {}).map(([n, d]) => [
      `${n} (${d.url ?? [d.command, ...(d.args ?? [])].join(' ')})`,
      ...Object.entries({ ...d.env, ...d.headers }).map(([k, v]) => `${k}=${v}`),
      ...(d.tools.length ? [d.tools.join(', ')] : []),
    ].join(' · ')).join('; ');
    default: return String(m[key]);
  }
}

/** A row the manifest has no use for (T-0344): an MCP watch's script and runtime, a script's MCP watch, no MCP servers. */
const unusedRow = (m: BotManifest, key: ProposalKey) =>
  (m.mcp ? key === 'script' || key === 'runtime' : key === 'mcp') || (key === 'mcpServers' && !Object.keys(m.mcpServers ?? {}).length);

/**
 * The manifest side by side with the version it replaces (none for a new bot): each field once, a change marked. A
 * row neither side uses is left out.
 */
export function proposalRows(before: BotManifest | null, after: BotManifest): BotProposalRow[] {
  return PROPOSAL_KEYS.filter((key) => !(unusedRow(after, key) && (!before || unusedRow(before, key)))).map((key) => {
    // A side that has no use for the row shows it empty: a script's runtime goes when its watch becomes MCP.
    const value = (m: BotManifest) => (unusedRow(m, key) ? '' : manifestValue(m, key));
    const a = value(after);
    const b = before ? value(before) : null;
    return { key, before: b, after: a, changed: before !== null && a !== b };
  });
}

/** One line of a file's diff: kept, added or removed. */
export interface DiffLine { k: ' ' | '+' | '-'; t: string }

/** A file's lines, CRLF or LF, with no empty line after its final newline. */
function lines(s: string): string[] {
  const l = s.replace(/\r\n/g, '\n').split('\n');
  if (l.length > 1 && l.at(-1) === '') l.pop();
  return l;
}

/**
 * A file's lines against its earlier text, in order (longest common lines kept). A new file is all added; a very long
 * one is shown removed and added whole rather than compared.
 */
export function fileDiff(before: string | null, after: string): DiffLine[] {
  const b = lines(after);
  if (before === null) return b.map((t) => ({ k: '+', t }));
  const a = lines(before);
  if (a.length > DIFF_LINES_MAX || b.length > DIFF_LINES_MAX) return [...a.map((t) => ({ k: '-' as const, t })), ...b.map((t) => ({ k: '+' as const, t }))];
  // Lengths of the longest common tail from each pair of positions.
  const n = a.length;
  const m = b.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ k: ' ', t: a[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ k: '-', t: a[i++] });
    else out.push({ k: '+', t: b[j++] });
  }
  while (i < n) out.push({ k: '-', t: a[i++] });
  while (j < m) out.push({ k: '+', t: b[j++] });
  return out;
}

/** Lines added and removed. */
export function diffCount(lines: readonly DiffLine[]): { add: number; del: number } {
  let add = 0;
  let del = 0;
  for (const l of lines) { if (l.k === '+') add++; else if (l.k === '-') del++; }
  return { add, del };
}

/** The kept lines a diff shows around each change; runs of more are folded to a gap. */
export function diffHunks(lines: readonly DiffLine[], around = 3): (DiffLine | { gap: number })[] {
  const near = lines.map(() => false);
  lines.forEach((l, i) => {
    if (l.k === ' ') return;
    for (let x = Math.max(0, i - around); x <= Math.min(lines.length - 1, i + around); x++) near[x] = true;
  });
  // A file with no change at all shows whole.
  if (!near.includes(true)) return [...lines];
  const out: (DiffLine | { gap: number })[] = [];
  let gap = 0;
  lines.forEach((l, i) => {
    if (near[i]) {
      if (gap) out.push({ gap });
      gap = 0;
      out.push(l);
    } else gap++;
  });
  if (gap) out.push({ gap });
  return out;
}

export type ProposeError = 'name' | 'taken' | 'repo' | 'job' | 'bot';

/**
 * What propose_bot was given, checked: a new bot needs a free name, a registered repository and a job; a change to a
 * bot names it by `bot` (its name) and keeps its repository and job (changed in its settings).
 */
export function proposeInput(
  a: { name?: unknown; repo?: unknown; job?: unknown; bot?: unknown },
  bots: readonly Pick<Bot, 'id' | 'name' | 'repo' | 'job'>[],
  repos: readonly string[],
): { error: ProposeError } | { botId: string | null; name: string; repo: string; job: string } {
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  if (str(a.bot)) {
    const b = bots.find((x) => x.name === cleanBotName(str(a.bot)));
    if (!b) return { error: 'bot' };
    return { botId: b.id, name: b.name, repo: b.repo, job: b.job };
  }
  const name = cleanBotName(str(a.name));
  const bad = botNameError(name, bots);
  if (bad) return { error: bad === 'taken' ? 'taken' : 'name' };
  const repo = str(a.repo);
  if (!repos.includes(repo)) return { error: 'repo' };
  const job = str(a.job);
  if (!job) return { error: 'job' };
  return { botId: null, name, repo, job };
}

/** The builder's working rules, added to its task's prompt. */
export const BUILDER_RULES = [
  'You are the bot builder. Write a bot package in a new folder under your task folder: bot.json (the manifest), the script it names, and analyze.md (how to analyze a change, in the user\'s words).',
  'bot.json fields: script, runtime (node | python | pwsh | bash), every (minutes, at least 5), timeoutSec, maxOutputKb, analyzeWhen (changed | always | flag), ignore (JSON paths left out of the comparison), secrets (names only), requires (programs the script calls, such as gh or sentry-cli: a run fails when one is not on the PATH), env (plain values the script reads, such as {"SENTRY_ORG": "acme"}; never secrets), github (true when the script calls gh), analyst (worker | dispatcher), model, maxAnalysesPerDay, cooldownMin.',
  'MCP: mcpServers names the servers the bot uses, by a-z name: {"command": "npx", "args": [...], "env": {...}} (list the command in requires) or {"url": "https://...", "headers": {...}}, each with "tools": the names of the tools the bot uses. A credential is "${NAME}" of one of secrets, as "Authorization": "Bearer ${SENTRY_TOKEN}". Tasks of the bot get these servers; the user switches each tool on or off. A watch can call a read-only tool on its timer instead of running a script: "mcp": {"server": "sentry", "tool": "list_issues", "args": {...}} in place of script and runtime.',
  'The script prints one JSON object with stable key order. Put values that change every run (times, request ids, counters) in ignore. Set "notify": true for analyzeWhen flag. Its working folder is $OMA_STATE; the previous output is the file $OMA_PREV.',
  'Read secrets only from environment variables by name; never write a value into a file or the output.',
  'Run bot_dry_run on the folder until it exits 0 with the output you expect, then call propose_bot. The user approves it on a card; you get the answer as a message. After a rejection, change the package and propose again.',
];

/** A builder task's prompt: the user's request, the bot it changes (with its latest failures), then the rules. */
export function builderPrompt(request: string, bot?: { name: string; version: number | null; job: string; trouble?: string | null } | null): string {
  const about = bot
    ? [`Change the bot "${bot.name}"${bot.version ? ` (its approved version v${bot.version}; propose_bot with bot: "${bot.name}")` : ''}. Its job: ${bot.job}`, bot.trouble ? `Its latest failures:\n${bot.trouble}` : '']
    : [];
  return [request.trim(), '', ...about.filter(Boolean), '', ...BUILDER_RULES.map((r) => `- ${r}`)].join('\n').replace(/\n{3,}/g, '\n\n');
}

/** A builder task's title: the request's first line, cut short. */
export function builderTitle(request: string, max = 60): string {
  const line = request.trim().split('\n')[0]?.trim() ?? '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** What the builder is told after the user answers its proposal. */
export function proposalReply(o: { name: string; version: number; approved: boolean; reason?: string | null; error?: string | null }): string {
  if (o.approved && o.error) return `[Bot approval] The user approved ${o.name} v${o.version}, but it could not be installed: ${o.error}. Fix the package and propose again.`;
  return o.approved
    ? `[Bot approval] The user approved ${o.name} v${o.version}; it is installed and runs on its timer.`
    : `[Bot approval] The user rejected ${o.name} v${o.version}.${o.reason ? ` Their words: ${o.reason}` : ''} Change the package and propose again, or say why not.`;
}

/**
 * Who hears the answer to a proposal (T-0321): its Worker while that one is not archived and not on another task by
 * now (a message would wake an archived Worker, or land in someone else's work), else the Dispatcher.
 */
export function proposalListener(w: { status: string } | null, current: string | null, taskId: string | null): 'worker' | 'dispatcher' {
  return w && w.status !== 'archived' && (current === null || (taskId !== null && current === taskId)) ? 'worker' : 'dispatcher';
}

/** A builder task's prompt as given (by the Dispatcher, say) with the builder's rules added once. */
export function withBuilderRules(prompt: string): string {
  return prompt.includes(BUILDER_RULES[0]) ? prompt : builderPrompt(prompt);
}

/** The Worker of the latest builder task: a new builder task goes back to it when it is free (it knows the bots). */
export function lastBuilder(tasks: readonly Pick<Task, 'role' | 'workerId' | 'createdAt'>[]): string | null {
  let best: Pick<Task, 'workerId' | 'createdAt'> | null = null;
  for (const x of tasks) if (x.role === 'bot-builder' && x.workerId && (!best || x.createdAt > best.createdAt)) best = x;
  return best?.workerId ?? null;
}

/** A builder task not ended yet: queued, at work, or waiting for the user or the Dispatcher. */
const BUILDING = new Set<Task['status']>(['queued', 'blocked', 'running', 'waiting', 'paused']);

/**
 * A builder at work on the bot (T-0341): its newest builder task that has not ended, and the version it would make.
 * Bot Home's chip shows it while the builder works.
 */
export function builderAt<T extends Pick<Task, 'role' | 'botId' | 'status' | 'createdAt'>>(bot: Pick<Bot, 'id' | 'watch'>, tasks: readonly T[]): { task: T; version: number } | null {
  let best: T | null = null;
  for (const x of tasks) if (x.role === 'bot-builder' && x.botId === bot.id && BUILDING.has(x.status) && (!best || x.createdAt > best.createdAt)) best = x;
  return best ? { task: best, version: (bot.watch?.version ?? 0) + 1 } : null;
}

/** A setting's name on the card and the Script tab. */
export const settingLabel = (say: Say, key: string) => say(`bot.k.${key}` as Key);

/** A setting's value as manifestValue gave it, in words and units; '—' for none. */
export function shownValue(say: Say, key: string, raw: string | null): string {
  if (raw === null) return '—';
  if (key === 'model') return raw ? modelLabel(raw) : say('bot.v.default');
  if (!raw) return '—';
  const n = Number(raw);
  switch (key) {
    case 'every': case 'cooldownMin': return say('bot.v.min', { n });
    case 'timeoutSec': return say('bot.v.sec', { n });
    case 'maxOutputKb': return `${n} KB`;
    case 'maxAnalysesPerDay': return say('bot.v.perDay', { n });
    case 'analyzeWhen': return raw === 'changed' || raw === 'always' || raw === 'flag' ? say(`bot.v.${raw}`) : raw;
    case 'github': return say(raw === 'on' ? 'bot.v.on' : 'bot.v.off');
    case 'analyst': return raw.replace(/^worker\b/, 'Worker').replace(/^dispatcher\b/, 'Dispatcher');
    default: return raw;
  }
}
