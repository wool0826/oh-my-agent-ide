// What Codex (app-server) reports, turned into what the app shows and counts.
// Shapes follow the protocol Codex 0.167 generates with `codex app-server generate-ts`; only the fields used are typed.

import type { Shell } from './shellWords';
import type { Spend } from './spend';

export interface CodexItem {
  type: string;
  id?: string;
  text?: string;
  command?: string;
  changes?: { path: string; kind?: unknown }[];
  server?: string;
  tool?: string;
  query?: string;
}

export interface CodexUsage {
  totalTokens?: number;
  inputTokens?: number;
  cachedInputTokens?: number;
  cacheWriteInputTokens?: number;
  outputTokens?: number;
}

export interface CodexRateWindow { usedPercent: number; windowDurationMins: number | null; resetsAt: number | null }
export interface CodexRateLimits {
  primary?: CodexRateWindow | null;
  secondary?: CodexRateWindow | null;
  planType?: string | null;
  rateLimitReachedType?: string | null;
}

const SHELL_EXE = /(?:^|[\\/])(?:(powershell|pwsh)|bash|zsh|sh)(?:\.exe)?$/i;

/** The words of the line that starts a shell, quotes and escapes taken out; null when it is more than one plain command. */
function wrapperWords(line: string): string[] | null {
  const out: string[] = [];
  let word: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === ' ' || c === '\t') { if (word !== null) out.push(word); word = null; continue; }
    // An operator or a substitution outside quotes: the line does more than start that shell.
    if (/[;&|<>()`$\r\n]/.test(c)) return null;
    word ??= '';
    if (c === '"' || c === "'") {
      // PowerShell writes a quote inside quotes twice; bash ends one string there and starts the next.
      const twice = !!SHELL_EXE.exec(out[0] ?? '')?.[1];
      for (i++; line[i] !== c || (twice && line[i + 1] === c && i++ > 0); i++) {
        if (i >= line.length) return null;
        if (c === '"' && line[i] === '\\' && /["\\$`]/.test(line[i + 1] ?? '')) i++;
        word += line[i];
      }
    } else if (c === '\\' && /[^\w\s]/.test(line[i + 1] ?? '')) word += line[++i];
    else word += c;
  }
  if (word !== null) out.push(word);
  return out;
}

/**
 * The command as the model meant it: Codex reports it wrapped in the shell it starts, as one quoted word
 * (`"…\powershell.exe" -Command 'git status'`, `bash -lc "git commit -m \"x\""`). The quoting of that word is undone, or
 * an always-ask rule reads a quote inside it wrong (T-0603). A line of any other shape is given back whole.
 */
export function plainCommand(command: string): string {
  const line = command.trim();
  const words = wrapperWords(line);
  if (!words || words.length < 3 || !SHELL_EXE.test(words[0])) return line;
  const opts = words.slice(1, -1);
  return /^-(?:Command|l?c)$/i.test(opts.pop()!) && opts.every((o) => /^-(?:NoProfile|NoLogo|NonInteractive|l)$/i.test(o)) ? words[words.length - 1] : line;
}

/** The shell that wrapper starts, so the command inside is read the way it will run (shellWords.ts). Bash when there is none. */
export function commandShell(command: string): Shell {
  const exe = /^(?:"([^"]*)"|'([^']*)'|([^"'\s]+))\s/.exec(command.trim());
  return exe && SHELL_EXE.exec(exe[1] ?? exe[2] ?? exe[3])?.[1] ? 'powershell' : 'bash';
}

const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/** The tool line for an item Codex started, in the words the app uses for Claude's tools; null when it is not a tool. */
export function itemTool(item: CodexItem, max = 140): { name: string; summary: string } | null {
  switch (item.type) {
    case 'commandExecution':
      return { name: 'Bash', summary: `$ ${plainCommand(String(item.command ?? '')).slice(0, max)}` };
    case 'fileChange': {
      const files = (item.changes ?? []).map((c) => base(c.path));
      const shown = files.slice(0, 3).join(', ');
      return { name: 'Edit', summary: `Edit ${shown}${files.length > 3 ? ` +${files.length - 3}` : ''}`.trim() };
    }
    case 'mcpToolCall':
      return { name: `${item.server ?? 'mcp'}.${item.tool ?? ''}`, summary: item.tool ?? '' };
    case 'dynamicToolCall':
      return { name: item.tool ?? 'tool', summary: item.tool ?? 'tool' };
    case 'webSearch':
      return { name: 'WebSearch', summary: `WebSearch ${String(item.query ?? '').slice(0, max)}`.trim() };
    default:
      return null;
  }
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * A thread's running token totals as the app's Spend. Codex gives no price, so the cost stays 0.
 * Its input count includes the cached tokens; the app keeps them apart.
 */
export function usageSpend(total: CodexUsage | null | undefined): Spend {
  const cached = num(total?.cachedInputTokens);
  return {
    costUsd: 0,
    input: Math.max(0, num(total?.inputTokens) - cached),
    output: num(total?.outputTokens),
    cacheRead: cached,
    cacheWrite: num(total?.cacheWriteInputTokens),
  };
}

/** A turn that failed because the plan's allowance is used up (not a passing throttle, which Codex retries itself). */
export function isUsageLimit(info: unknown): boolean {
  return info === 'usageLimitExceeded' || info === 'sessionBudgetExceeded';
}

/** One usage window as the toolbar's rings read it. */
export interface UsageWindowView { utilization: number; minutes: number | null; resetsAt: string | null }

/**
 * The account's usage windows, shortest first. A plan reports one or two (a free plan: one 30-day window;
 * paid plans: a 5-hour one and a weekly one).
 */
export function limitWindows(rl: CodexRateLimits | null | undefined): UsageWindowView[] {
  return [rl?.primary, rl?.secondary]
    .filter((w): w is CodexRateWindow => !!w && typeof w.usedPercent === 'number')
    .map((w) => ({
      utilization: Math.max(0, Math.min(100, Math.round(w.usedPercent))),
      minutes: w.windowDurationMins ?? null,
      resetsAt: w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : null,
    }))
    .sort((a, b) => (a.minutes ?? Infinity) - (b.minutes ?? Infinity));
}
