// Away mode (T-0316): while the user is away, the Dispatcher settles most decisions itself. The rules only: which
// decision is allowed as it stands, which the Dispatcher judges and which waits for the user; what is locked; and
// what the return digest shows. src/main/away.ts carries them out.

import { shellBrief } from './brief';
import { ASK_RULES, type AskRule } from './grants';
import { canMerge } from './prMerge';
import { readShell, shellOf, type ShellCmd } from './shellWords';
import { ALLOW, type AwayEntry, type AwayRun, type Decision, type PrChecks } from './types';

/** What an always-ask rule does while the user is away. */
export type AwayChoice = 'wait' | 'judge' | 'allow';
export const AWAY_CHOICES: readonly AwayChoice[] = ['wait', 'judge', 'allow'];
export const AWAY_CHOICE_DEFAULT: AwayChoice = 'wait';

/** How long Away lasts, in hours; 0 is until the user turns it off. */
export const AWAY_HOURS = [1, 2, 4, 0] as const;
export const AWAY_HOURS_DEFAULT = 0;

/** Always-ask rules whose every match is a locked action (force push, deploy, deleting outside, unreadable): no setting. */
export const AWAY_LOCKED_RULES: readonly AskRule[] = ['ask.forcePush', 'ask.deploy', 'ask.k8s', 'ask.infra', 'ask.repoDelete', 'ask.rmHome', 'ask.unread'];

/** The rules with a "while away" setting, in Settings' order. A PR merge goes by its CI instead. */
export const AWAY_RULES: readonly AskRule[] = ASK_RULES.filter((r) => !AWAY_LOCKED_RULES.includes(r) && r !== 'ask.merge');

/** Kinds of action that always wait for the user while away, whatever is set. */
export const AWAY_LOCKS = ['forcePush', 'remoteDelete', 'release', 'message', 'secret', 'outsideDelete'] as const;
export type AwayLock = (typeof AWAY_LOCKS)[number];

/** Keeps only known rules and choices, so a hand-edited settings file cannot hold anything else. */
export function cleanAwayRules(v: unknown): Partial<Record<AskRule, AwayChoice>> {
  const out: Partial<Record<AskRule, AwayChoice>> = {};
  if (!v || typeof v !== 'object') return out;
  for (const r of AWAY_RULES) {
    const c = (v as Record<string, unknown>)[r];
    if (typeof c === 'string' && (AWAY_CHOICES as readonly string[]).includes(c) && c !== AWAY_CHOICE_DEFAULT) out[r] = c as AwayChoice;
  }
  return out;
}

export function cleanAwayHours(v: unknown): number {
  return (AWAY_HOURS as readonly number[]).includes(Number(v)) ? Number(v) : AWAY_HOURS_DEFAULT;
}

/** The setting for one rule: a locked rule waits, the merge rule goes by CI, and an unset one waits. */
export function awayChoice(rules: Partial<Record<string, AwayChoice>>, rule: string): AwayChoice {
  if ((AWAY_LOCKED_RULES as readonly string[]).includes(rule)) return 'wait';
  return rules[rule] ?? AWAY_CHOICE_DEFAULT;
}

/** When Away ends by itself, or null for "until turned off". */
export function awayUntil(since: number, hours: number): string | null {
  return hours > 0 ? new Date(since + hours * 3600_000).toISOString() : null;
}

/** The run is past its end. */
export function awayExpired(run: Pick<AwayRun, 'until'> | null | undefined, now: number): boolean {
  return !!run?.until && Date.parse(run.until) <= now;
}

// ---- what a tool call touches ----

/** A tool call the decision is about: the tool, what it was given, and the Worker's folder. */
export interface AwayAct {
  tool: string;
  input: unknown;
  /** The Worker's worktree (or folder); null when not known, and then nothing is inside it. */
  cwd: string | null;
  /** The always-ask rule the call matches (grants.ts ASK_RULES), or null. Switched-off rules are not named. */
  rule: string | null;
}

const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Read', 'Glob', 'Grep', 'LS']);
const SECRET = /(?:^|[\s"'=:/\\])(?:\.env(?:\.[\w-]+)?|\.ssh|id_rsa|id_ed25519|id_ecdsa|\.npmrc|\.netrc|\.pypirc|\.aws|\.docker[\\/]config\.json|\.kube[\\/]config|\.git-credentials|credentials?(?:\.\w+)?|secrets?(?:\.\w+)?|[\w.-]+\.(?:pem|p12|pfx|key|keystore|jks))(?=$|[\s"'/\\;:,)])/i;
const SECRET_CMDS: [string, RegExp][] = [['gh', /^auth$/], ['git', /^credential/], ['security', /^(find|dump|export)/], ['op', /./], ['vault', /./], ['pass', /./], ['aws', /^configure$/], ['printenv', /^|./], ['keytar', /./]];
const REMOVERS = new Set(['rm', 'remove-item', 'ri', 'rmdir', 'rd', 'del', 'erase', 'unlink', 'shred']);
const PUBLISH: Record<string, RegExp> = {
  npm: /^(publish|unpublish|deprecate|dist-tag)$/, pnpm: /^publish$/, yarn: /^(publish|npm)$/, bun: /^publish$/, cargo: /^(publish|yank)$/,
  twine: /^upload$/, gem: /^(push|yank)$/, poetry: /^publish$/, uv: /^publish$/, dotnet: /^nuget$/, mvn: /^deploy$/, gradle: /^publish/,
  docker: /^(push|login)$/, podman: /^push$/, vsce: /^publish$/, ovsx: /^publish$/, vercel: /./, netlify: /^deploy$/, firebase: /^deploy$/,
  fly: /^deploy$/, flyctl: /^deploy$/, heroku: /./, wrangler: /^(deploy|publish)$/, serverless: /^deploy$/, sls: /^deploy$/, eb: /^deploy$/,
  helm: /^(install|upgrade|uninstall|rollback|delete|del|un|push)$/, kubectl: /^(apply|create|delete|scale|rollout|edit|patch|drain|replace|set)$/,
  terraform: /^(apply|destroy|import)$/, tofu: /^(apply|destroy|import)$/, pulumi: /^(up|destroy)$/,
};
const MAILERS = new Set(['sendmail', 'mail', 'mailx', 'mutt', 'send-mailmessage', 'msmtp', 'swaks']);
const WEB = new Set(['curl', 'wget', 'invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm', 'http', 'xh']);
const MESSAGE_TOOL = /(send|post|comment|reply|message|mail|publish|share|invite|tweet|create_?issue|create_?event|notify)/i;

const isFlag = (a: string) => /^-{1,2}[A-Za-z]/.test(a);

/** A path in the forward-slash form, its `.` and `..` worked out; case kept. */
function norm(p: string): string {
  const abs = /^(?:[A-Za-z]:)?[\\/]/.test(p);
  const parts: string[] = [];
  for (const s of p.replace(/\\/g, '/').split('/')) {
    if (!s || s === '.') continue;
    if (s === '..') { if (parts.length && parts.at(-1) !== '..') parts.pop(); else parts.push('..'); } else parts.push(s);
  }
  return (abs && !/^[A-Za-z]:$/.test(parts[0] ?? '') ? '/' : '') + parts.join('/');
}

/** Paths that are the home folder or an environment variable: never inside a worktree. */
const HOMEISH = /^(?:~|\$HOME\b|\$\{HOME\}|\$env:|%[A-Za-z_]+%)/i;

/** The path is inside the folder (or is it). A relative path is taken from the folder. */
export function insideDir(dir: string | null, p: string): boolean {
  if (!dir || !p || HOMEISH.test(p)) return false;
  const absolute = /^(?:[A-Za-z]:)?[\\/]/.test(p) || /^[A-Za-z]:$/.test(p);
  const full = norm(absolute ? p : `${dir}/${p}`);
  const base = norm(dir);
  // A drive letter says Windows, where case does not tell two paths apart.
  const fold = /^[A-Za-z]:/.test(base) ? (s: string) => s.toLowerCase() : (s: string) => s;
  const a = fold(full), b = fold(base);
  return !a.split('/').includes('..') && (a === b || a.startsWith(`${b}/`));
}

/** A word of a command that reads as a path: not an option, not a URL, and with a slash, a home sign or a dot start. */
function pathWord(a: string): boolean {
  if (!a || isFlag(a) || /^[a-z][\w+.-]*:\/\//i.test(a)) return false;
  return /[\\/]/.test(a) || HOMEISH.test(a) || /^\.\.?$/.test(a) || /^[A-Za-z]:/.test(a);
}

function gitPushParts(c: ShellCmd): { flags: string[]; refs: string[] } | null {
  if (c.prog !== 'git' || c.args[0] !== 'push') return null;
  const flags = c.args.slice(1).filter(isFlag);
  const words = c.args.slice(1).filter((a) => !isFlag(a));
  return { flags, refs: words.slice(1) };
}

function ghWords(c: ShellCmd): string[] {
  const out: string[] = [];
  for (let i = 0; i < c.args.length && out.length < 2; i++) {
    const a = c.args[i];
    if (a === '-R' || a === '--repo' || a === '--hostname') i++;
    else if (!a.startsWith('-')) out.push(a.toLowerCase());
  }
  return out;
}

function ghApi(c: ShellCmd): { method: string; path: string } | null {
  if (ghWords(c)[0] !== 'api') return null;
  let method = '', path = '', body = false;
  for (let i = c.args.indexOf('api') + 1; i < c.args.length; i++) {
    const a = c.args[i];
    if (a === '-X' || a === '--method') method = c.args[++i] ?? '';
    else if (/^--method=/.test(a)) method = a.slice(9);
    else if (/^-X./.test(a)) method = a.slice(2);
    else if (/^(-f|-F|--field|--raw-field|--input)$/.test(a)) { body = true; i++; }
    else if (/^(-H|--header|-q|--jq|-t|--template|--hostname|--cache|-p|--preview)$/.test(a)) i++;
    else if (!a.startsWith('-') && !path) path = a;
  }
  return { method: (method || (body ? 'POST' : 'GET')).toUpperCase(), path: path.replace(/^https?:\/\/[^/]+\//i, '').replace(/^\/+/, '') };
}

/** What a command does that may never go ahead while away, or null. */
function cmdLock(c: ShellCmd, cwd: string | null): AwayLock | null {
  const sub = (c.args[0] ?? '').toLowerCase();
  const push = gitPushParts(c);
  if (push) {
    if (push.flags.some((f) => f === '--force' || f === '--mirror' || f.startsWith('--force-with-lease') || f.startsWith('--force-if-includes') || /^-[a-z]*f[a-z]*$/i.test(f) && !f.startsWith('--')) || push.refs.some((r) => r.startsWith('+'))) return 'forcePush';
    if (push.flags.some((f) => f === '--delete' || f === '-d' || f === '--prune') || push.refs.some((r) => r.startsWith(':'))) return 'remoteDelete';
  }
  if (c.prog === 'gh') {
    const [w0, w1] = ghWords(c);
    if (w0 === 'release') return 'release';
    if ((w0 === 'repo' && w1 === 'delete') || (w0 === 'repo' && w1 === 'archive')) return 'remoteDelete';
    if ((w0 === 'pr' || w0 === 'issue') && ['comment', 'review', 'create', 'close', 'reopen', 'edit', 'lock'].includes(w1 ?? '') && !(w0 === 'pr' && w1 === 'create')) return 'message';
    if (w0 === 'workflow' && w1 === 'run') return 'release';
    if (w0 === 'gist' && w1 === 'create') return 'message';
    const api = ghApi(c);
    if (api && api.method !== 'GET') {
      if (/(^|\/)git\/refs?\b/.test(api.path) && api.method === 'DELETE') return 'remoteDelete';
      if (/(^|\/)(releases|deployments|dispatches)\b/.test(api.path)) return 'release';
      if (/(^|\/)(comments|issues|reviews|discussions|gists)\b/.test(api.path) || api.path === 'graphql') return 'message';
      if (api.method === 'DELETE') return 'remoteDelete';
    }
  }
  const pub = PUBLISH[c.prog];
  if (pub && pub.test(sub)) return 'release';
  if (MAILERS.has(c.prog)) return 'message';
  if (WEB.has(c.prog) && c.args.some((a, i) => /^(-d|--data.*|-F|--form|--json|-T|--upload-file|-Body|-InFile|--post-data|--post-file)$/i.test(a)
    || (/^(-X|--request|-Method)$/i.test(a) && !/^(GET|HEAD|OPTIONS)$/i.test(c.args[i + 1] ?? '')))) return 'message';
  for (const [prog, verb] of SECRET_CMDS) if (c.prog === prog && verb.test(sub)) return 'secret';
  if (REMOVERS.has(c.prog) || (c.prog === 'find' && c.args.includes('-delete'))) {
    const targets = c.args.filter((a) => a && !isFlag(a) && !(/^\/[A-Za-z]$/.test(a) && c.prog !== 'rm'));
    if (targets.some((a) => !insideDir(cwd, a))) return 'outsideDelete';
  }
  return null;
}

/** The locked kind of action a tool call is, or null. These always wait for the user while away. */
export function awayLock(tool: string, input: unknown, cwd: string | null): AwayLock | null {
  const v = (input ?? {}) as Record<string, unknown>;
  const shell = shellOf(tool);
  if (shell) {
    const text = String(v.command ?? '');
    const line = readShell(text, shell);
    for (const c of line.cmds) {
      const lock = cmdLock(c, cwd);
      if (lock) return lock;
    }
    return SECRET.test(text) ? 'secret' : null;
  }
  if (FILE_TOOLS.has(tool)) {
    const p = String(v.file_path ?? v.notebook_path ?? v.path ?? '');
    return p && SECRET.test(` ${p}`) ? 'secret' : null;
  }
  const name = tool.split('__').pop() ?? '';
  if (tool.startsWith('mcp__') && MESSAGE_TOOL.test(name)) return 'message';
  return null;
}

const say = (k: string) => k;

/**
 * The call changes only what can be put back inside the Worker's worktree: a file tool on a path inside it, or a
 * shell line that only reads or writes there (no network, no delete, nothing it cannot read to its end).
 */
export function awayReversible(tool: string, input: unknown, cwd: string | null): boolean {
  if (!cwd) return false;
  const v = (input ?? {}) as Record<string, unknown>;
  if (FILE_TOOLS.has(tool)) {
    const p = String(v.file_path ?? v.notebook_path ?? v.path ?? '');
    return p ? insideDir(cwd, p) : tool === 'Glob' || tool === 'Grep' || tool === 'LS';
  }
  const shell = shellOf(tool);
  if (!shell) return false;
  const text = String(v.command ?? '');
  const line = readShell(text, shell);
  if (line.unread || !line.cmds.length) return false;
  const { tags } = shellBrief(say, tool, { command: text });
  if (tags.some((x) => x !== 'read' && x !== 'write')) return false;
  if (line.cmds.some((c) => c.prog === 'cd' || c.prog === 'set-location' || c.prog === 'pushd')) {
    if (line.cmds.some((c) => (c.prog === 'cd' || c.prog === 'set-location' || c.prog === 'pushd') && c.args.some((a) => !isFlag(a) && !insideDir(cwd, a)))) return false;
  }
  if (line.cmds.some((c) => c.args.some((a) => pathWord(a) && !insideDir(cwd, a)))) return false;
  // Files written with `>` count as words of the line too.
  const out = [...text.matchAll(/(?<![-=<>&\d])>>?\s*["']?([^\s"';&|<>()]+)/g)].map((m) => m[1]).filter((f) => !/^(\/dev\/null|\$null|nul|&\d)$/i.test(f));
  return out.every((f) => insideDir(cwd, f));
}

// ---- the verdict ----

/** Why a decision waits for the user while away. */
export type AwayWait = 'limit' | 'kind' | 'locked' | 'rule' | 'outside' | 'ci';

export type AwayVerdict =
  | { kind: 'auto'; answer: string }
  | { kind: 'judge' }
  | { kind: 'wait'; why: AwayWait; lock?: AwayLock };

export interface AwayInput {
  /** A usage limit holds every account: Away pauses and everything waits. */
  limited: boolean;
  /** The "while away" setting of each always-ask rule. */
  rules: Partial<Record<string, AwayChoice>>;
  /** permission: the call it is about. */
  act?: AwayAct | null;
  /** permission under the merge rule: the checks of the task's PR. */
  pr?: PrChecks | null;
}

/**
 * What happens to a decision that comes in while away: allowed as it stands (`auto`), judged by the Dispatcher, or
 * held for the user. Plans are approved and Worker questions go to the Dispatcher. A permission is allowed when it
 * only touches the worktree in a way that can be put back; an always-ask rule goes by its own setting; a merge goes
 * ahead only with CI green; a locked kind of action, and anything else, waits. No answer is ever taken as a yes.
 */
export function awayVerdict(d: Pick<Decision, 'source' | 'kind'>, x: AwayInput): AwayVerdict {
  if (x.limited) return { kind: 'wait', why: 'limit' };
  if (d.kind === 'ci' || d.source === 'dispatcher') return { kind: 'wait', why: 'kind' };
  if (d.source === 'plan') return { kind: 'auto', answer: ALLOW };
  if (d.source === 'question') return { kind: 'judge' };
  const act = x.act;
  if (!act) return { kind: 'wait', why: 'kind' };
  const lock = awayLock(act.tool, act.input, act.cwd);
  if (lock) return { kind: 'wait', why: 'locked', lock };
  if (act.rule) {
    if ((AWAY_LOCKED_RULES as readonly string[]).includes(act.rule)) return { kind: 'wait', why: 'locked' };
    if (act.rule === 'ask.merge') return canMerge(x.pr) && x.pr?.ci === 'passing' ? { kind: 'auto', answer: ALLOW } : { kind: 'wait', why: 'ci' };
    const c = awayChoice(x.rules, act.rule);
    return c === 'allow' ? { kind: 'auto', answer: ALLOW } : c === 'judge' ? { kind: 'judge' } : { kind: 'wait', why: 'rule' };
  }
  return awayReversible(act.tool, act.input, act.cwd) ? { kind: 'auto', answer: ALLOW } : { kind: 'wait', why: 'outside' };
}

// ---- the run and its digest ----

/** Kept entries of one run; older ones go first. */
export const AWAY_KEEP = 200;

/** The run with one more settled decision; one decision is kept once. */
export function withEntry(run: AwayRun, e: AwayEntry): AwayRun {
  const handled = [...run.handled.filter((x) => x.id !== e.id), e].slice(-AWAY_KEEP);
  return { ...run, handled };
}

/** The run with a decision that waits for the user. */
export function withHeld(run: AwayRun, id: string): AwayRun {
  return run.held.includes(id) ? run : { ...run, held: [...run.held, id].slice(-AWAY_KEEP) };
}

export interface AwayReturn {
  /** How long it lasted, in whole minutes (at least 1). */
  minutes: number;
  /** Decisions held for the user that still wait. */
  waiting: string[];
  /** What was settled, newest first. */
  handled: AwayEntry[];
}

/** The return digest of an ended run: how long, what still waits, and what was settled. */
export function awayReturn(run: AwayRun, decisions: readonly Pick<Decision, 'id' | 'status'>[], now: number): AwayReturn {
  const end = run.endedAt ? Date.parse(run.endedAt) : now;
  const minutes = Math.max(1, Math.round((end - Date.parse(run.since)) / 60_000));
  const pending = new Set(decisions.filter((d) => d.status === 'pending').map((d) => d.id));
  return { minutes, waiting: run.held.filter((id) => pending.has(id)), handled: [...run.handled].reverse() };
}

/** The run ended at `at`: kept as the last run until the user marks it seen. Nothing in it is a reason to show none. */
export function endRun(run: AwayRun, at: string): AwayRun {
  const end = run.until && Date.parse(run.until) < Date.parse(at) ? run.until : at;
  return { ...run, endedAt: end };
}
