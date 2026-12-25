/**
 * A report-only task (T-0345): the Worker of a bot set to Report only reads and reports, and changes nothing. What it
 * may call is a short list; everything else is refused, so a tool nobody listed never runs as a write. A shell line
 * runs only when every command in it reads (shellWords.ts finds them, also inside `$( )`, pipes and `bash -c`) and
 * nothing in it writes to a file with `>`. The gate sits before the permission mode (a PreToolUse deny) and in the
 * permission handler, so no mode, grant or Away rule lets a write through.
 */
import { botToolGate, type AllowedTools } from './botMcp';
import { hidesOption, steers } from './shellPaths';
import { readShell, shellOf, type ShellCmd } from './shellWords';

/** Tools that only read, ask or plan in the Worker's own head. Task/Agent: a subagent's calls meet the same hooks. */
const READ_TOOLS = new Set([
  'Read', 'Glob', 'Grep', 'LS', 'WebSearch', 'WebFetch', 'TodoWrite', 'ToolSearch', 'AskUserQuestion', 'Task', 'Agent', 'Skill',
  'BashOutput', 'TaskOutput',
]);

/** The app's own tools that run code or write a bot's package: everything else of `oma` reports, asks or remembers. */
const OMA_WRITES = new Set(['bot_dry_run', 'propose_bot']);

/** Programs that only print, search or move around, in bash and PowerShell (lower case, as shellWords gives them). */
const READ_PROGS = new Set([
  'ls', 'dir', 'cat', 'type', 'head', 'tail', 'wc', 'grep', 'egrep', 'fgrep', 'rg', 'findstr', 'sort', 'uniq', 'cut', 'tr', 'jq',
  'diff', 'cmp', 'echo', 'printf', 'pwd', 'cd', 'which', 'where', 'stat', 'file', 'basename', 'dirname', 'date', 'true', 'false',
  'get-childitem', 'gci', 'get-content', 'gc', 'get-item', 'gi', 'select-string', 'sls', 'set-location', 'sl', 'get-location',
  'test-path', 'get-command', 'resolve-path', 'write-output', 'write-host', 'select-object', 'select', 'where-object', 'sort-object',
  'measure-object', 'format-table', 'ft', 'format-list', 'fl', 'convertfrom-json', 'convertto-json', 'out-string', 'join-path',
  'split-path',
]);

const GIT_READ = new Set(['status', 'diff', 'show', 'log', 'blame', 'rev-parse', 'ls-files', 'ls-tree', 'cat-file', 'grep', 'describe', 'rev-list', 'merge-base', 'shortlog']);
const GH_READ_VERBS = new Set(['view', 'list', 'diff', 'checks', 'status']);
const GH_READ_GROUPS = new Set(['pr', 'issue', 'run', 'release', 'workflow', 'label', 'repo']);

/** Flags of these git commands that list and nothing else. */
const LISTS: Record<string, RegExp> = {
  branch: /^(-a|-r|-v|-vv|--list|--all|--remotes|--show-current|--contains|--merged|--no-merged)$/,
  tag: /^(-l|--list|-n\d*|--contains|--merged|--no-merged|--points-at|--sort=.*)$/,
  remote: /^(-v|--verbose)$/,
};

function gitReads(args: string[]): boolean {
  const sub = (args[0] ?? '').toLowerCase();
  const rest = args.slice(1);
  // `--output` writes a file; `-O` opens the matches in a program, also as `-nO…` and `--open=…`.
  if (rest.some((a) => /^--output(=|$)/.test(a) || /^(-O|--open)/.test(a) || (sub === 'grep' && /^-[^-efmABC]*O/.test(a)))) return false;
  if (GIT_READ.has(sub)) return true;
  if (sub === 'remote') return rest.length === 0 || rest[0] === 'get-url' || rest.every((a) => LISTS.remote.test(a));
  if (sub === 'branch' || sub === 'tag') {
    // A name is a pattern only after --list (else it makes a branch or a tag), or the value of a filter.
    const listing = rest.some((a) => a === '-l' || a === '--list');
    return rest.every((a, i) => LISTS[sub].test(a) || (!a.startsWith('-') && (listing || /^(--contains|--merged|--no-merged|--points-at)$/.test(rest[i - 1] ?? ''))));
  }
  if (sub === 'stash') return rest[0] === 'list' || rest[0] === 'show';
  if (sub === 'config') return rest.some((a) => /^(--get|--get-all|--get-regexp|--list|-l)$/.test(a)) && !rest.some((a) => /^(--add|--unset|--unset-all|--replace-all|--rename-section|--remove-section|-e|--edit)$/.test(a));
  return false;
}

function ghReads(args: string[]): boolean {
  const group = (args[0] ?? '').toLowerCase();
  const verb = (args[1] ?? '').toLowerCase();
  if (group === 'search') return true;
  if (group === 'api') {
    // GET only: no other method, no fields (which make it a POST), no body from a file, and no GraphQL (mutations).
    const method = args.find((_, i) => /^(-X|--method)$/.test(args[i - 1] ?? '')) ?? args.find((a) => /^--method=/.test(a))?.slice(9) ?? args.find((a) => /^-X./.test(a))?.slice(2);
    if (method && !/^get$/i.test(method)) return false;
    if (args.some((a) => /^(-f|-F|--field|--raw-field|--input)(=|$)/.test(a) || /^-[fF]./.test(a))) return false;
    return !args.slice(1).some((a) => /^graphql$/i.test(a));
  }
  if (group === 'repo') return verb === 'view';
  if (group === 'run' && verb === 'watch') return true;
  return GH_READ_GROUPS.has(group) && GH_READ_VERBS.has(verb);
}

/** One command of a line reads only. */
export function readsOnly(c: ShellCmd): boolean {
  if (c.prog === 'git') return gitReads(c.args);
  if (c.prog === 'gh') return ghReads(c.args);
  if (c.prog === 'find') return !c.args.some((a) => /^-(delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/.test(a));
  // sort -o / -uo / --output write a file; --compress-program runs one.
  if (c.prog === 'sort') return !c.args.some((a) => /^-[^-]*o/.test(a) || /^--(output|compress-program)/.test(a));
  // rg --pre / --hostname-bin run a program.
  if (c.prog === 'rg') return !c.args.some((a) => /^--(pre|pre-glob|hostname-bin)(=|$)/.test(a));
  // uniq IN OUT writes OUT.
  if (c.prog === 'uniq') return c.args.filter((a) => !a.startsWith('-')).length <= 1;
  if (c.prog === 'file') return !c.args.some((a) => /^(-[^-]*C|--compile)/.test(a));
  if (c.prog === 'date') return !c.args.some((a) => /^(-[^-]*s|--set)/.test(a));
  return READ_PROGS.has(c.prog);
}

/** Why a shell line may not run in a report-only task, or null when every command in it only reads. */
export function shellReadOnly(command: string, tool: string): string | null {
  const shell = shellOf(tool);
  if (!shell) return null;
  const line = readShell(String(command ?? ''), shell);
  // `opaque`: a wrapper, a command in text or git's `-c` may run more than the commands listed.
  if (line.unread || line.opaque || !line.cmds.length) return 'it could not be read as commands that only read';
  if (line.writes.length) return `it writes ${line.writes[0].path}`;
  // `GIT_EXTERNAL_DIFF=./x.sh git diff` runs x.sh.
  if (steers(line) || hidesOption(line)) return 'it sets a variable that changes what its commands do';
  const bad = line.cmds.find((c) => !readsOnly(c));
  return bad ? `${[bad.name, ...bad.args.slice(0, 2)].join(' ')} is not a read-only command` : null;
}

/**
 * Why a report-only task may not call `tool`, or null when it may. `botRead`: the bot's server tools that are switched
 * on and marked read-only by their server.
 */
export function readOnlyGate(tool: string, input: Record<string, unknown> | null | undefined, botRead: AllowedTools | null): { deny: string } | null {
  const say = (why: string) => ({ deny: `This task is report only: ${why}. Read and report; change nothing.` });
  if (READ_TOOLS.has(tool)) return null;
  if (tool.startsWith('mcp__oma__')) return OMA_WRITES.has(tool.slice(10)) ? say(`${tool.slice(10)} runs or writes code`) : null;
  if (tool.startsWith('mcp__bot-')) {
    const g = botToolGate(tool, botRead);
    return g ? say(`${tool} is not a read-only tool of this bot`) : null;
  }
  if (shellOf(tool)) {
    const why = shellReadOnly(String(input?.command ?? ''), tool);
    return why ? say(why) : null;
  }
  return say(`${tool} is not a read-only tool`);
}
