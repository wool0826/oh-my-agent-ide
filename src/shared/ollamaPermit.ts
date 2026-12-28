/**
 * What an agent on an Ollama server may run without a permission card (T-0403). Auto mode is off there (T-0399,
 * shared/ollama.ts sessionMode), so Claude Code runs in `acceptEdits` and asks the app for every other call. The
 * account's setting, or a task's own choice, lets some of those calls through without asking:
 * - `ask`: every call Claude Code asks about raises a card (the T-0399 behaviour, the default).
 * - `safe`: reads, and shell lines whose every command reads (shared/readOnly.ts) or runs a project's tests, lint or
 *   build (`npm test`, `npm run lint`, `pytest`, `go test`, `cargo check`, ...), with no `>` into a file.
 * - `all`: every call, like Claude Code's bypass mode.
 * In all three, the always-ask rules (Settings), questions and plan reviews still reach the user, a report-only task
 * and a bot's tool gate still refuse first (PreToolUse hooks), and plan mode is not changed.
 */
import type { askCause } from './askWhy';
import { readsOnly } from './readOnly';
import { hidesOption, steers } from './shellPaths';
import { readShell, shellOf, type ShellCmd } from './shellWords';

export type OllamaPermit = 'ask' | 'safe' | 'all';
export const OLLAMA_PERMITS: readonly OllamaPermit[] = ['ask', 'safe', 'all'];
export const DEFAULT_PERMIT: OllamaPermit = 'ask';

/** A stored or passed value, or null when it is none of the three. */
export function cleanPermit(v: unknown): OllamaPermit | null {
  return OLLAMA_PERMITS.includes(v as OllamaPermit) ? (v as OllamaPermit) : null;
}

/** The value a session runs with: the task's own choice, else its account's, else `ask`. */
export function effectivePermit(task: unknown, account: unknown): OllamaPermit {
  return cleanPermit(task) ?? cleanPermit(account) ?? DEFAULT_PERMIT;
}

/**
 * What a call may run with on a Claude account, where auto mode decides and hands over what it cannot (T-0717): `all`
 * when auto mode was only unsure (shared/askWhy.ts askCause) and the user switched that card off (askUnsure), else `ask`.
 */
export function unsurePermit(cause: ReturnType<typeof askCause>, askUnsure: boolean): OllamaPermit {
  return cause === 'unsure' && !askUnsure ? 'all' : 'ask';
}

/** Calls that are the user's to answer in every setting: a question, a plan to review. */
const USER_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode', 'EnterPlanMode']);

/**
 * Tools that change nothing. Read, Glob and Grep are not here: inside the session's folders Claude Code runs them
 * without asking, so what reaches the app is a read outside them (`~/.ssh`), which still asks under `safe`. WebFetch
 * still asks too: what it fetches can carry the session's data out in its address.
 */
const SAFE_TOOLS = new Set(['WebSearch', 'TodoWrite', 'ToolSearch', 'BashOutput', 'TaskOutput']);

/** Scripts of a package manager that check or build a project. */
const CHECK_SCRIPT = /^(test|tests|lint|typecheck|type-check|check|build|e2e)([:_-][\w:.-]*)?$/i;
/** Tools that npx runs to check a project. */
const NPX_CHECKS = new Set(['tsc', 'eslint', 'vitest', 'jest', 'mocha', 'prettier', 'biome']);
/** Subcommands per program that run tests, lint or a build. */
const CHECK_SUBS: Record<string, Set<string>> = {
  go: new Set(['test', 'vet', 'build']),
  cargo: new Set(['test', 'check', 'build', 'clippy']),
  dotnet: new Set(['test', 'build']),
  mvn: new Set(['test', 'verify', 'compile']),
  gradle: new Set(['test', 'check', 'build']),
  gradlew: new Set(['test', 'check', 'build']),
  make: new Set(['test', 'check', 'lint']),
  deno: new Set(['test', 'check', 'lint']),
  bun: new Set(['test']),
};

/**
 * Flags of those tools that rewrite sources, write a file where they are told, or run another program or plugin:
 * `eslint --fix`, `prettier --write`, `go build -o`, `go test -exec`, `pytest -p`, `jest --config`, `tsc --outDir`.
 */
const WRITE_OR_RUN_FLAG = /^(--fix(-[\w-]+)?|--write|-w|-o|--output|--out-?file|--out-?dir|--declaration-?dir|-exec|-toolexec|--junit-?xml|--basetemp|-p|--require|-r|--config|-c|--plugin|--loader|--import)(=|$)/i;

/**
 * One command runs a project's tests, lint or build, with none of the flags above, and nothing it downloads first.
 * What a test or build script of the project itself runs is the project's code: `safe` trusts the repository.
 */
export function runsChecks(c: ShellCmd): boolean {
  const [first = '', second = ''] = c.args;
  if (c.args.some((a) => WRITE_OR_RUN_FLAG.test(a))) return false;
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(c.prog)) {
    if (first === 'test' || first === 't') return true;
    if (first === 'run' || first === 'run-script') return CHECK_SCRIPT.test(second);
    // `yarn lint`, `pnpm typecheck`: a script by its name.
    if (c.prog !== 'npm' && CHECK_SCRIPT.test(first)) return true;
  }
  // npx -y / --package fetches a program first.
  if (c.prog === 'npx') return !c.args.some((a) => /^(-y|--yes|-p|--package)(=|$)/.test(a)) && NPX_CHECKS.has(first);
  if (c.prog === 'node') return first === '--test';
  if (c.prog === 'pytest' || c.prog === 'tsc' || c.prog === 'eslint') return true;
  if (/^python3?$|^py$/.test(c.prog)) return first === '-m' && (second === 'pytest' || second === 'unittest');
  return CHECK_SUBS[c.prog]?.has(first.toLowerCase()) ?? false;
}

/** A shell line passes `safe`: it can be read, every command in it reads or runs checks, and it writes no file. */
export function safeShell(command: string, tool: string): boolean {
  const shell = shellOf(tool);
  if (!shell) return false;
  const line = readShell(String(command ?? ''), shell);
  if (line.unread || line.opaque || !line.cmds.length) return false;
  if (line.writes.length || steers(line) || hidesOption(line)) return false;
  return line.cmds.every((c) => readsOnly(c) || runsChecks(c));
}

/**
 * The call goes ahead without a card under `permit`. `alwaysAsk`: an always-ask rule asked about it (it asks in every
 * setting).
 */
export function permitPasses(permit: OllamaPermit, tool: string, input: Record<string, unknown> | null | undefined, alwaysAsk = false): boolean {
  if (permit === 'ask' || alwaysAsk || USER_TOOLS.has(tool)) return false;
  if (permit === 'all') return true;
  if (SAFE_TOOLS.has(tool)) return true;
  return shellOf(tool) ? safeShell(String(input?.command ?? ''), tool) : false;
}
