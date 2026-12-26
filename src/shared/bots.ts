// Bots (T-0317): a standing job on one repository with its own memory file, done by the Dispatcher each time one of
// its triggers fires. The triggers are the app's automations (schedules and GitHub events) with the bot's id; the
// tasks a run hands to Workers carry the bot too, and its Bot Home sorts them. Pure: main and the window both use it.

import { isEventKind, nextRun, PER_DAY_DEFAULT, type TriggerChoice } from './automations';
import { watchTrouble } from './botWatch';
import { QUEUED } from './taskStatus';
import type { AutoTrigger, Automation, Bot, BotPermission, BotRun, BotTemplateId, Decision, Task } from './types';

/* ---------- names ---------- */

export const BOT_NAME_MAX = 32;
export type BotNameError = 'empty' | 'chars' | 'long' | 'taken';

/** A name as the bot keeps it: trimmed, lower case, spaces and "_" as "-", no "-" twice or at either end. */
export function cleanBotName(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * What is wrong with a cleaned name, or null. It names a file (bots/<name>.md), so only a–z, 0–9 and "-"; and no two
 * bots share one (`self`: the bot being changed, which may keep its own).
 */
export function botNameError(name: string, others: readonly Pick<Bot, 'id' | 'name'>[], self?: string): BotNameError | null {
  if (!name) return 'empty';
  if (name.length > BOT_NAME_MAX) return 'long';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) return 'chars';
  if (others.some((b) => b.id !== self && b.name === name)) return 'taken';
  return null;
}

/** A template's name for a new bot, with "-2", "-3"… after it while another bot has it. */
export function freeBotName(base: string, others: readonly Pick<Bot, 'name'>[]): string {
  const taken = new Set(others.map((b) => b.name));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** The bot's memory file, relative to the memory folder. */
export const botMemoryFile = (name: string) => `bots/${name}.md`;

/**
 * Where a removed bot's memory file goes (`day`: YYYY-MM-DD, then "-2", "-3"… while `taken` says the file is there):
 * kept, but under a name no bot can have, so a new bot of the same name starts with an empty memory.
 */
export function archivedBotMemoryFile(name: string, day: string, taken: (rel: string) => boolean = () => false): string {
  let rel = `bots/${name}.${day}.md`;
  for (let n = 2; taken(rel); n++) rel = `bots/${name}.${day}-${n}.md`;
  return rel;
}

/* ---------- templates ---------- */

/** One trigger of a bot: when, what the Dispatcher is told then, and at most how many runs a day (null: no limit). */
export interface BotTrigger { trigger: AutoTrigger; prompt: string; maxPerDay: number | null }

export interface BotTemplate { id: Exclude<BotTemplateId, 'custom'>; name: string; permission: BotPermission; job: string; triggers: BotTrigger[] }

/** The templates in the order the dialog offers them; 'custom' after them starts with no job and no trigger. */
export const TEMPLATE_IDS: readonly BotTemplateId[] = ['ciWatch', 'prReview', 'release', 'issueTriage', 'deps', 'security', 'docs', 'stalePrs', 'digest', 'custom'];

/** The dialog's template tiles (T-0343): Custom and Builder are ways in of their own, in the New bot menu. */
export const TEMPLATE_TILES = TEMPLATE_IDS.filter((id): id is Exclude<BotTemplateId, 'custom'> => id !== 'custom');

/** How the New bot menu starts a bot (T-0343): from a template, from nothing, or by asking the bot builder. */
export const NEW_BOT_WAYS = ['template', 'custom', 'builder'] as const;
export type NewBotWay = typeof NEW_BOT_WAYS[number];

const ev = (kind: Extract<AutoTrigger['kind'], 'ciFailed' | 'prOpened' | 'reviewRequested' | 'issueLabel' | 'merged' | 'securityAlert'>, prompt: string, more: { label?: string } = {}): BotTrigger =>
  ({ trigger: { kind, ...more }, prompt, maxPerDay: PER_DAY_DEFAULT });

/**
 * What each template fills in. The job and the prompts go to the model, so they are in English as the app's other
 * instructions are; the repository is the bot's, added to its event triggers when it is made (templateTriggers).
 * The Dispatcher has no shell, so every job hands what needs gh (a diff, a log, a comment, labels) to a Worker.
 */
export const BOT_TEMPLATES: Record<Exclude<BotTemplateId, 'custom'>, BotTemplate> = {
  ciWatch: {
    id: 'ciWatch', name: 'ci-watch', permission: 'auto',
    job: 'Watch CI on the default branch and on open PRs. When a run fails, hand it to a Worker as a task of kind other on this repository: read the failed run\'s log with gh, tell a real failure from a flaky one, and report the cause. When the cause is in the code, hand the fix to a Worker as a code task. Keep a list of flaky tests in your memory.',
    triggers: [ev('ciFailed', 'A CI run failed. Have a Worker find the cause from its log, and hand a fix to a Worker if it is in the code.')],
  },
  prReview: {
    id: 'prReview', name: 'pr-review', permission: 'auto',
    job: 'Review pull requests. Hand each review to a Worker as a task of kind other on this repository: read the diff with gh, check it against the repository\'s rules and what your memory says, and post the findings as one review comment with gh. Change no code: the Worker posts the review only, and no code task is made unless the user asks.',
    triggers: [ev('prOpened', 'A PR was opened. Review it.'), ev('reviewRequested', 'Your review was requested. Review the PR.')],
  },
  release: {
    id: 'release', name: 'release', permission: 'plan',
    job: 'Prepare releases. Hand them to a Worker as one code task on this repository: collect what was merged since the last tag, write the release notes, and open one PR with the version bump and the changelog.',
    triggers: [{ trigger: { kind: 'weekly', day: 5, time: '15:00' }, prompt: 'Prepare this week\'s release if anything was merged since the last tag.', maxPerDay: null }],
  },
  issueTriage: {
    id: 'issueTriage', name: 'triage', permission: 'plan',
    job: 'Triage issues. Hand each new one to a Worker as a task of kind other on this repository: read the issue with gh, find the likely cause in the code, and add labels and a short comment with gh. Hand small, clear fixes to a Worker as code tasks.',
    triggers: [
      ev('issueLabel', 'An issue got the label. Triage it.', { label: 'bug' }),
      { trigger: { kind: 'daily', time: '09:00', weekdays: true }, prompt: 'Go over the open issues not triaged yet.', maxPerDay: null },
    ],
  },
  // T-0341: five more, on the triggers the app has.
  deps: {
    id: 'deps', name: 'deps', permission: 'plan',
    job: 'Keep the dependencies up to date. Hand it to a Worker as one code task on this repository: find the outdated dependencies with the package manager, update the ones that are safe (patch and minor versions, and major ones whose changelog breaks nothing this code uses), run the tests, and open one PR that lists what was left out and why. Keep in your memory the updates that broke something before.',
    triggers: [{ trigger: { kind: 'weekly', day: 1, time: '09:00' }, prompt: 'Check the dependencies for updates.', maxPerDay: null }],
  },
  security: {
    id: 'security', name: 'security', permission: 'plan',
    job: 'Handle security alerts. Hand each one to a Worker as a task of kind other on this repository: read the alert with gh api, check whether this code uses the affected part, and report the risk. When the fix is a dependency update or a small code change, hand it to a Worker as a code task.',
    triggers: [ev('securityAlert', 'A security alert was opened. Have a Worker assess it, and hand a fix to a Worker if one is needed.')],
  },
  docs: {
    id: 'docs', name: 'docs', permission: 'plan',
    job: 'Keep the docs in step with the code. Hand it to a Worker as one code task on this repository: read what was merged since the last round with gh, find the README and docs pages it made out of date, and open one PR that fixes them. Change no code. When nothing in the docs needs to change, make no task.',
    triggers: [{ trigger: { kind: 'weekly', day: 5, time: '10:00' }, prompt: 'Bring the docs up to date with what was merged this week.', maxPerDay: null }],
  },
  stalePrs: {
    id: 'stalePrs', name: 'stale-prs', permission: 'auto',
    job: 'Keep open PRs moving. Hand it to a Worker as a task of kind other on this repository: list the open PRs with no activity for 7 days with gh, and post one short comment on each that says what it waits for (a review, CI, a conflict, its author). Change no code and close nothing. Keep in your memory the PRs pinged and when, so none is pinged twice in a week.',
    triggers: [{ trigger: { kind: 'daily', time: '10:00', weekdays: true }, prompt: 'Go over the open PRs that stalled.', maxPerDay: null }],
  },
  digest: {
    id: 'digest', name: 'digest', permission: 'auto',
    job: 'Write a daily digest of this repository. Hand it to a Worker as a task of kind other on this repository: with gh, collect what was merged, opened and failed in CI in the last day and the issues opened, and report it as a short list. Change no code and post nothing.',
    triggers: [{ trigger: { kind: 'daily', time: '09:00', weekdays: true }, prompt: 'Write the digest of the last day.', maxPerDay: null }],
  },
};

/** An event trigger watches the bot's repository; a schedule is left as it is. */
export function withRepo(t: AutoTrigger, repo: string): AutoTrigger {
  return isEventKind(t.kind) ? { ...t, repo } as AutoTrigger : t;
}

/** A template's triggers for a bot on `repo`; none for 'custom'. */
export function templateTriggers(id: BotTemplateId, repo: string): BotTrigger[] {
  if (id === 'custom') return [];
  return BOT_TEMPLATES[id].triggers.map((x) => ({ ...x, trigger: withRepo(x.trigger, repo) }));
}

/** A trigger added by hand from the trigger menu: its usual settings, on the bot's repository. */
export function defaultTrigger(choice: TriggerChoice, repo: string): BotTrigger {
  const at = (t: AutoTrigger, prompt: string): BotTrigger => ({ trigger: withRepo(t, repo), prompt, maxPerDay: isEventKind(t.kind) ? PER_DAY_DEFAULT : null });
  switch (choice) {
    case 'daily': return at({ kind: 'daily', time: '09:00', weekdays: false }, 'Do your daily round.');
    case 'weekdays': return at({ kind: 'daily', time: '09:00', weekdays: true }, 'Do your daily round.');
    case 'weekly': return at({ kind: 'weekly', time: '09:00', day: 1 }, 'Do your weekly round.');
    case 'every': return at({ kind: 'every', hours: 6 }, 'Do your round.');
    case 'issueLabel': return at({ kind: 'issueLabel', label: 'bug' }, 'An issue got the label. Handle it.');
    default: return at({ kind: choice }, 'Handle what happened.');
  }
}

/** The name a bot's automation is listed under: the bot, then what it is told. */
export function botAutoTitle(name: string, prompt: string, max = 48): string {
  const line = `${name}: ${prompt.trim().split('\n')[0].replace(/\s+/g, ' ')}`;
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/* ---------- what a bot does ---------- */

/** What a "Run now" on a bot's event trigger asks for, by the event it waits for. */
const RUN_NOW_WHAT: Record<string, string> = {
  prOpened: 'open PRs', reviewRequested: 'open PRs', issueLabel: 'open issues', ciFailed: 'recent CI runs', merged: 'recently merged PRs',
  prComment: 'recent PR comments', mergeConflict: 'open PRs in conflict', securityAlert: 'open security alerts',
};

/**
 * "Run now" on a bot: its first schedule with what it says (a schedule needs no event); with only event triggers
 * there is no event to tell, so the first of them with a prompt that asks the bot to go over what is open now.
 * Null when the bot has no trigger.
 */
export function runNowPlan(bot: Pick<Bot, 'id' | 'repo'>, autos: readonly Automation[]): { auto: Automation; prompt: string } | null {
  const mine = botAutos(bot, autos);
  const sched = mine.find((a) => !isEventKind(a.trigger.kind));
  if (sched) return { auto: sched, prompt: sched.prompt };
  if (!mine.length) return null;
  return { auto: mine[0], prompt: sweepPrompt(mine, bot.repo) };
}

function sweepPrompt(autos: readonly Automation[], repo: string): string {
  const what = [...new Set(autos.map((a) => RUN_NOW_WHAT[a.trigger.kind]).filter(Boolean))];
  return `Go over the ${what.join(' and ') || 'open work'} on ${repo} that need your job now.`;
}

/**
 * One trigger of the bot run now (T-0343: the Runs tab's Rerun and the trigger chip's Run now): a schedule with its
 * prompt; an event, which has no event to hand over, as a run asked to go over what that event is about now. None when
 * the bot does not have that trigger.
 */
export function triggerRunPlan(bot: Pick<Bot, 'id' | 'repo'>, autos: readonly Automation[], autoId: string): { auto: Automation; prompt: string } | null {
  const a = botAutos(bot, autos).find((x) => x.id === autoId);
  if (!a) return null;
  return { auto: a, prompt: isEventKind(a.trigger.kind) ? sweepPrompt([a], bot.repo) : a.prompt };
}

/**
 * The model a bot's task runs on (T-0341): the bot's own when it has one the accounts still offer (`known`), else
 * none and the settings decide. A builder task is the builder's, not the bot's work.
 */
export function botTaskModel(bot: Pick<Bot, 'model'> | null | undefined, role: string | null | undefined, known: (id: string) => boolean): string | null {
  const m = bot?.model?.trim();
  return m && role !== 'bot-builder' && known(m) ? m : null;
}

/** A model from the window for a bot: trimmed, null for none (the settings' Worker model). */
export function cleanBotModel(v: unknown): string | null {
  const m = typeof v === 'string' ? v.trim() : '';
  return m && m.length <= 100 ? m : null;
}

/** The bot permissions in the order the Permission seg shows them (T-0345 adds Report only). */
export const BOT_PERMISSIONS: readonly BotPermission[] = ['auto', 'plan', 'report'];

/** A precheck's longest command (T-0345). */
export const PRECHECK_MAX = 500;
/** How long a precheck may run before its run is skipped. */
export const PRECHECK_MS = 60_000;

/** A precheck command from the window: one line, trimmed, null for none. */
export function cleanPrecheck(v: unknown): string | null {
  const c = typeof v === 'string' ? v.replace(/\s*[\r\n]+\s*/g, ' ').trim() : '';
  return c ? c.slice(0, PRECHECK_MAX) : null;
}

/** How a precheck runs: in the platform's shell, as a repository's setup command does (main/repos.ts runSetup). */
export function precheckShell(cmd: string, platform: string, shell: string | undefined): { cmd: string; args: string[] } {
  return platform === 'win32'
    ? { cmd: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', cmd] }
    : { cmd: shell || '/bin/sh', args: ['-lc', cmd] };
}

/** A precheck that failed, as its skipped run keeps it: the exit (null: it timed out or did not start) and its last line. */
export function precheckSkip(r: { exit: number | null; timedOut: boolean; spawnError: string | null; stdout: string; stderr: string }): NonNullable<BotRun['skipped']> | null {
  if (r.exit === 0 && !r.timedOut && !r.spawnError) return null;
  const why = r.spawnError ?? (r.timedOut ? `No end in ${PRECHECK_MS / 1000} s.` : (r.stderr.trim() || r.stdout.trim()));
  return { exit: r.timedOut || r.spawnError ? null : r.exit, tail: why.split(/\r?\n/).filter((l) => l.trim()).slice(-2).join(' ').slice(0, 300) };
}

/** The bot's triggers. */
export const botAutos = (bot: Pick<Bot, 'id'>, autos: readonly Automation[]) => autos.filter((a) => a.botId === bot.id);

/** When a trigger chip's menu says it runs next (T-0343): a schedule switched on, of a bot not paused; else none. */
export function trigNext(a: Pick<Automation, 'enabled' | 'nextRunAt'>, bot: Pick<Bot, 'paused'>): string | null {
  return a.enabled && !bot.paused ? a.nextRunAt : null;
}

/** The bot's tasks, oldest first. */
export const botTasks = (bot: Pick<Bot, 'id'>, tasks: readonly Task[]) => tasks.filter((x) => x.botId === bot.id);

/** An automation that must not fire: its bot is paused or gone. One with no bot is never held. */
export function botHolds(a: Pick<Automation, 'botId'>, bots: readonly Pick<Bot, 'id' | 'paused'>[]): boolean {
  if (!a.botId) return false;
  const b = bots.find((x) => x.id === a.botId);
  return !b || b.paused;
}

/**
 * Whether a waiting run of a bot is dropped when its turn would start (T-0347): a fired run while the bot is paused or
 * gone (botHolds); a question the user asked only once the bot is gone, as pausing stops its triggers, not the user.
 */
export function botRunHeld(botId: string, ask: boolean, bots: readonly Pick<Bot, 'id' | 'paused'>[]): boolean {
  return ask ? !bots.some((b) => b.id === botId) : botHolds({ botId }, bots);
}

/** Why a bot named from outside the window (the command line, or /bot on the phone) does not run; null when it does. */
export type BotRunRefusal = { error: 'noBot' | 'phoneOff' | 'paused'; name: string };

/** The bot `named` runs now, or why not (T-0347). `phone`: asked from Telegram, which needs the bot's switch on. */
export function botRunFor<B extends Pick<Bot, 'id' | 'name' | 'paused' | 'telegram'>>(named: string, bots: readonly B[], phone: boolean): { bot: B } | BotRunRefusal {
  const b = findBot(named, bots);
  if (!b) return { error: 'noBot', name: named.trim() };
  if (phone && !b.telegram) return { error: 'phoneOff', name: b.name };
  if (b.paused) return { error: 'paused', name: b.name };
  return { bot: b };
}

/** Whether a run's result goes to the phone: always for an automation of no bot; for a bot's, as the bot is set. */
export function botNotifies(botId: string | undefined, bots: readonly Pick<Bot, 'id' | 'telegram'>[]): boolean {
  if (!botId) return true;
  return bots.find((b) => b.id === botId)?.telegram ?? false;
}

/** The bot named by its id or its name (any case and spacing, as cleanBotName keeps it); null when there is none. */
export function findBot<B extends Pick<Bot, 'id' | 'name'>>(named: string | undefined | null, bots: readonly B[]): B | null {
  const n = named?.trim();
  if (!n) return null;
  return bots.find((x) => x.id === n || x.name === cleanBotName(n)) ?? null;
}

/** Which bot a task made now belongs to: `bot` (null for none), or why create_task must name one. */
export type TaskBot = { bot: string | null } | { error: string };

/**
 * The bot a task made in a Dispatcher turn belongs to. Only a bot's turn makes bot tasks (a bot's run is a turn of its
 * own, so `turnBots` is empty in any other turn and a `bot` the model passes there is ignored). In a bot's turn: the
 * bot named when it is one of the turn's, else the turn's bot; with several (it should not happen) the model must name
 * one.
 */
export function taskBot(named: string | undefined | null, turnBots: readonly string[], bots: readonly Pick<Bot, 'id' | 'name'>[]): TaskBot {
  const ids = [...new Set(turnBots)].filter((id) => bots.some((b) => b.id === id));
  if (!ids.length) return { bot: null };
  const b = findBot(named, bots);
  if (b && ids.includes(b.id)) return { bot: b.id };
  if (ids.length === 1) return { bot: ids[0] };
  const names = ids.map((id) => bots.find((x) => x.id === id)!.name);
  return { error: `This turn answers several bots (${names.join(', ')}). Pass bot with the name of the one the task is for.` };
}

const PERMISSION_NOTE: Partial<Record<Bot['permission'], string>> = {
  plan: ' Its tasks plan first: the Worker proposes a plan and the user approves it.',
  // T-0345: the Worker's tools refuse every write, so a task that needs one fails; ask for a report instead.
  report: ' It is report only: its Workers read and report, and cannot change files, commit, push, open PRs or post anything. Make every task kind "other" and ask for findings, not changes.',
};

/**
 * What the Dispatcher hears before an automation's message when the automation is a bot's: who it acts as, the job,
 * the repository, how its tasks run, and its memory file as it is now. `ask`: the user's own question to the bot from
 * its home (T-0347), answered as the bot rather than taken as a run of its job.
 */
export function botNote(bot: Pick<Bot, 'name' | 'repo' | 'job' | 'permission'>, memory: string, url = '', ask = false): string {
  const mem = memory.trim();
  return [
    ask
      ? `[Bot: ${bot.name}] The user asks the bot "${bot.name}" (repository ${bot.repo}) the message below. Answer as the bot, from its job and memory below; hand work to a Worker only when the message asks for it.`
      : `[Bot: ${bot.name}] For this message you act as the bot "${bot.name}" on the repository ${bot.repo}. Do its job below.`,
    `You have no shell: work that needs gh, git or another command (reading a PR, an issue or a CI log, posting a review or a comment, adding labels) goes to a Worker with create_task, kind "other" when no code changes and "code" for a change. Give every task repo "${bot.repo}" and bot "${bot.name}"${url ? `, and tell the Worker to run gh with --repo ${url}` : ''}.${PERMISSION_NOTE[bot.permission] ?? ''}`,
    `Save what the bot should know next time with remember (scope "bot", bot "${bot.name}").`,
    `Job:\n${bot.job.trim() || '(none)'}`,
    `Memory (${botMemoryFile(bot.name)}):\n${mem || '(empty)'}`,
  ].join('\n');
}

/* ---------- Bot Home ---------- */

/** A row of "Needs your decision": a card waiting on one of the bot's tasks, or the task waiting for the user. */
export interface NeedsRow { task: Task; decision: Decision | null }
/** A row of "Planned": a schedule of the bot and when it runs next. */
export interface PlannedRow { auto: Automation; at: string }

export interface BotHome {
  needs: NeedsRow[];
  /** Queued for a slot, held for a merge, or a PR open (CI, review, merge). */
  waiting: Task[];
  /** At work: running, or waiting for the Dispatcher's answer. */
  progress: Task[];
  planned: PlannedRow[];
}

/** How many next runs "Planned" lists. */
export const PLANNED_MAX = 5;

/**
 * Which section each of the bot's tasks goes in. A task with a pending card, or waiting for the user, needs the user;
 * one waiting for the Dispatcher is in progress like a running one; queued, held and PR open wait. Ended tasks are
 * only counted (botCounts). Planned: the next run of each schedule that is on (none while the bot is paused), soonest
 * first; a schedule that has no next run stored gets one worked out from `now` as automations do.
 */
export function botHome(bot: Pick<Bot, 'id' | 'paused'>, tasks: readonly Task[], decisions: readonly Decision[], autos: readonly Automation[], now: Date): BotHome {
  const mine = botTasks(bot, tasks);
  const ids = new Set(mine.map((x) => x.id));
  const needs: NeedsRow[] = [];
  for (const d of decisions) {
    if (d.status !== 'pending' || !d.taskId || !ids.has(d.taskId)) continue;
    needs.push({ task: mine.find((x) => x.id === d.taskId)!, decision: d });
  }
  const carded = new Set(needs.map((r) => r.task.id));
  for (const x of mine) if (x.status === 'waiting' && x.waitingOn !== 'dispatcher' && !carded.has(x.id)) needs.push({ task: x, decision: null });
  const asking = new Set(needs.map((r) => r.task.id));
  const progress = mine.filter((x) => !asking.has(x.id) && (x.status === 'running' || (x.status === 'waiting' && x.waitingOn === 'dispatcher')));
  const waiting = mine.filter((x) => !asking.has(x.id) && (QUEUED.has(x.status) || x.status === 'pr_open'));
  const planned = bot.paused ? [] : botAutos(bot, autos)
    .filter((a) => a.enabled && !isEventKind(a.trigger.kind))
    .map((a) => ({ auto: a, at: a.nextRunAt ?? nextRun(a.trigger, now)?.toISOString() ?? '' }))
    .filter((r) => r.at)
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(0, PLANNED_MAX);
  return { needs, waiting, progress, planned };
}

/**
 * The bot at a glance, as its dot shows it: paused, its watch's files need approving again, a secret or a program
 * is missing (T-0339, T-0647) or its watch keeps failing (T-0312), needs the user, its run waits for a usage limit (T-0339), at work,
 * waiting, or idle.
 */
export type BotState = 'paused' | 'approval' | 'setup' | 'error' | 'needs' | 'limit' | 'working' | 'waiting' | 'idle';

/** `limited`: the bot's run waits for a usage limit to reset or an account to be switched on (BotWait). */
export function botState(bot: Pick<Bot, 'paused' | 'watch'>, home: Pick<BotHome, 'needs' | 'progress' | 'waiting'>, limited = false): BotState {
  if (bot.paused) return 'paused';
  const trouble = watchTrouble(bot.watch);
  if (trouble) return trouble;
  if (home.needs.length) return 'needs';
  if (limited) return 'limit';
  if (home.progress.length) return 'working';
  if (home.waiting.length) return 'waiting';
  return 'idle';
}

/** How many ended tasks "Recent" lists (T-0342). */
export const RECENT_MAX = 3;

/** A row of "Recent": an ended task of the bot, when it ended, and how (its PR merged, done, or failed). */
export interface RecentRow { task: Task; at: string; how: 'merged' | 'done' | 'failed' }

/**
 * The bot's tasks that ended, newest first (T-0342): done or merged, and failed ones the user did not stop. A cancelled
 * or stopped task is not news. When: its merge, else its end, else its last change.
 */
export function botRecent(bot: Pick<Bot, 'id'>, tasks: readonly Task[], max = RECENT_MAX): RecentRow[] {
  const rows: RecentRow[] = [];
  for (const x of botTasks(bot, tasks)) {
    if (x.status !== 'done' && !(x.status === 'failed' && !x.stopped)) continue;
    const merged = x.prState === 'MERGED';
    rows.push({ task: x, at: (merged && x.mergedAt) || x.finishedAt || x.updatedAt, how: merged ? 'merged' : x.status === 'done' ? 'done' : 'failed' });
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, max);
}

/**
 * Bot Home's sections split in two (T-0342): the empty ones fold to their heading in one line, the others keep their
 * rows below it. Each keeps its order.
 */
export function foldSections<T extends { n: number }>(secs: readonly T[]): { zero: T[]; full: T[] } {
  return { zero: secs.filter((x) => x.n === 0), full: secs.filter((x) => x.n > 0) };
}

/** Trigger runs a bot keeps (T-0339). */
export const BOT_RUNS_KEEP = 50;

/** The bot's runs with `run` first, at most `keep`. */
export function withRun(runs: readonly BotRun[] | undefined, run: BotRun, keep = BOT_RUNS_KEEP): BotRun[] {
  return [run, ...(runs ?? [])].slice(0, keep);
}

/** The Bot Home's footer: tasks done (PR merged or ended well), failed, and all of them. */
export function botCounts(bot: Pick<Bot, 'id'>, tasks: readonly Task[]): { done: number; failed: number; total: number } {
  const mine = botTasks(bot, tasks);
  return {
    done: mine.filter((x) => x.status === 'done' || x.prState === 'MERGED').length,
    failed: mine.filter((x) => x.status === 'failed' && !x.stopped).length,
    total: mine.length,
  };
}
