// Data shapes shared by the main process and the renderer.

import type { SessionSpend, Spend } from './spend';
import type { UsageClock } from './usage';
import type { PaceSamples } from './usagePace';
import type { TryView } from './tryBranch';
import type { UpdateView } from './update';
import type { UpdateAsk } from './updateApp';
import type { ChangeAsk } from './changeCard';
import type { SettingsView } from './settingsTable';
import type { ChatEv } from './chatEvents';
import type { SuggestedReply } from './suggestedReplies';
import type { SleepView } from './autoSleep';
import type { TelegramView } from './remote';
import type { BotMemoryState } from './memoryTidy';
import type { McpSeen } from './botMcp';
import type { RelayState } from './shellRelay';
import type { RunAsks } from './shellInput';
import type { Published } from './published';

export type Lang = 'en' | 'ko';

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

import type { OllamaServer } from './ollama';
import type { OllamaPermit } from './ollamaPermit';

export type UsageWindow = { utilization: number | null; resetsAt: string | null };

export type AccountPlan = 'team' | 'enterprise';

/**
 * Whose agents an account or a model belongs to: Claude Code, Codex signed in with a ChatGPT account, or Claude Code
 * on an Ollama server's models (T-0365).
 */
export type Provider = 'claude' | 'chatgpt' | 'ollama';

/** At most this many accounts can be registered. */
export const MAX_ACCOUNTS = 4;

export interface AccountView {
  id: string;
  label: string;
  /** token: stored OAuth token, login: this PC's existing Claude Code login */
  kind: 'token' | 'login';
  plan: AccountPlan;
  provider: Provider;
  /** ChatGPT: the plan Codex reports (free, plus, pro, ...). */
  planLabel?: string | null;
  /**
   * ChatGPT: how long the windows in `fiveHour` and `sevenDay` really are, in minutes (a plan has one or two windows,
   * and not of those lengths). Unset for Claude accounts, whose windows are 5 hours and 7 days.
   */
  windowMins?: [number | null, number | null] | null;
  fiveHour: UsageWindow;
  sevenDay: UsageWindow;
  usageUpdatedAt: string | null;
  /** endpoint: the usage endpoint; probe: the headers of a one-token request (a token the endpoint refuses); events: its sessions. */
  usageSource: 'endpoint' | 'probe' | 'events' | null;
  /** The server asked the app to wait before reading usage again (429), until then. */
  usageBackoffUntil: string | null;
  /** Recent readings per window (shared/usagePace.ts): the recent pace of the forecast. */
  pace?: PaceSamples | null;
  /** A usage limit rejected the account. */
  limited: boolean;
  /** When that limit resets, while it holds. */
  limitedUntil: string | null;
  lastError: string | null;
  /** Switched off in Settings, now (shared/accountPause.ts): nothing new starts on it. */
  paused: boolean;
  /** While off for an hour: when it comes back on. */
  pausedUntil: string | null;
  /** Ollama: the server and the models it offered at the last check (T-0365). */
  ollama?: OllamaServer | null;
  /** Ollama: what its sessions run without a permission card (T-0403). */
  ollamaPermit?: OllamaPermit;
}

export interface Repo {
  name: string;
  url: string;
  path: string;
  description: string;
  defaultBranch: string;
  addedAt: string;
  /** A local folder with no `origin` remote: Workers branch from the local default branch, and nothing is pushed or opened as a PR. */
  local?: boolean;
  /** Shell command run in each new worktree (install dependencies, copy .env, ...). */
  setup?: string;
  /** Shell command that runs the project (a dev server, the app), started in a Worker's worktree on request. */
  run?: string;
  /** The port Worker W-01's run gets; each later Worker gets `portStep` more (shared/runEnv.ts). None: no PORT. */
  basePort?: number;
  /** 1, 10 or 100; 10 when unset. */
  portStep?: number;
  /** The repository's own skills added to every task on it (shared/skills.ts). */
  skills?: string[];
}

export type WorkerStatus = 'starting' | 'running' | 'waiting' | 'idle' | 'error' | 'archived';

export interface Worker {
  id: string;
  title: string;
  model: string;
  accountId: string | null;
  sessionId: string | null;
  cwd: string;
  repo: string | null;
  status: WorkerStatus;
  statusText: string;
  contextTokens: number;
  /** The window its last Claude Code process was started with (T-0727): it holds until the turn and its background work end. */
  window?: number;
  /** Its Claude model's own window, once Claude Code has shown it to be smaller than one asked for (T-0727). */
  modelWindow?: number | null;
  taskIds: string[];
  createdAt: string;
  lastActiveAt: string;
  knowledge: string;
  /** Running totals of its current session, to turn Claude Code's cumulative figures into per-turn ones. */
  sessionSpend?: SessionSpend | null;
  /** A question from the Dispatcher (ask_worker) that this Worker has not answered yet. */
  ask?: OpenNote | null;
  /** What this Worker asked the Dispatcher for (tell_dispatcher request, or a BLOCKED report), not answered yet. */
  request?: OpenNote | null;
  /** Its task is open but nothing has run it for a while, even after a reminder (shared/stall.ts). Cleared by its next turn. */
  stalledAt?: string | null;
  /** When the compaction of its conversation under way began; it takes no new work until that ends. Cleared on app start. */
  compactingSince?: string | null;
}

/** One step of a task's plan, as its Worker declared it; doneAt is set once the Worker reports it finished. */
export interface TaskStep {
  title: string;
  doneAt: string | null;
}

/** A question or request between the Dispatcher and a Worker that still waits for its answer. */
export interface OpenNote {
  text: string;
  at: string;
}

/** blocked: waiting for another task's PR to merge (afterTaskId). paused: stopped by the user or the Dispatcher until resumed (shared/pause.ts). */
export type TaskStatus = 'blocked' | 'queued' | 'running' | 'waiting' | 'paused' | 'pr_open' | 'done' | 'failed' | 'cancelled';

/** A correction of a summary by the Dispatcher (T-0512, shared/summaryEdit.ts): the text before it (null: none) and when. */
export interface TextEdit { was: string | null; at: string }

/** A task's change for the Today view: a short area tag, a noun phrase, and the result it was written from. */
export interface TaskChange { area: string; what: string; sig: string }

/** How T-0532 recounted an old task's spend: `fixed` (replaced, `was` the old count), `kept` (it was right), `none` (nothing to recount from). */
export interface SpendFix { how: 'fixed' | 'kept' | 'none'; at: string; was?: Spend }

export interface Task {
  id: string;
  title: string;
  prompt: string;
  kind: 'code' | 'other';
  repo: string | null;
  /** Null while it waits to start unassigned (shared/routing.ts lateBind): a Worker is picked when it can start. */
  workerId: string | null;
  /** The model its Worker runs, kept while it waits unassigned so the Worker picked later runs the same one. */
  model?: string | null;
  status: TaskStatus;
  branch: string | null;
  prUrl: string | null;
  prState: 'OPEN' | 'MERGED' | 'CLOSED' | null;
  /** Where the other PRs its report names stand, by lower-case URL, for those no task opened (shared/taskPrs.ts). */
  prStates?: Record<string, 'OPEN' | 'MERGED' | 'CLOSED'>;
  summary: string | null;
  /** The summary of its first result: what got better. `summary` becomes the story of the last fix (T-0694, shared/taskLine.ts). */
  firstSummary?: string;
  /** The Dispatcher corrected `summary` (T-0512, edit_summary): the text before each edit, the latest last. A new result drops them. */
  summaryEdits?: TextEdit[];
  files: string[];
  /** URLs the final report named besides its PR (published artifacts, other PRs), as "url" or "[title](url)". Unset on tasks saved before this existed. */
  links?: string[];
  /** The HTML files its Worker published, with the artifact each became (shared/published.ts). */
  published?: Published[];
  createdAt: string;
  updatedAt: string;
  /** When the task message reached the Worker. Null while a usage limit has kept it from starting; unset on tasks saved before this existed. */
  startedAt?: string | null;
  finishedAt: string | null;
  reviewSyncedAt: string | null;
  seenCommentIds: string[];
  /** Anchors of the PR comments its Worker posted, and when it last read them with gh, by PR: never handed back to it (shared/prComments.ts). */
  ownCommentRefs?: string[];
  commentReads?: Record<string, string>;
  /** Start this task only after that task's PR is merged. */
  afterTaskId?: string | null;
  /** Why a queued task waits: every Worker slot is taken (slot) or a usage limit holds every account (limit, or unset). */
  queueReason?: 'slot' | 'limit' | null;
  /** When it entered the queue (queued or blocked); cleared when it leaves. Set by stampQueued (shared/queue.ts). */
  queuedSince?: string | null;
  /** Its place in the queue when the user moved it (shared/queue.ts sortQueue); unset, it goes by queuedSince. Cleared when it leaves. */
  queueRank?: number | null;
  /** Pinned by the user: it starts before every task not pinned (shared/queue.ts). Cleared when it leaves the queue. */
  queuePinned?: boolean;
  /**
   * Held near the usage limit (T-0579, shared/usageHold.ts): queued with reason limit until every account's forecast
   * clears; the time (ISO) it is expected to start, the earliest reset. Unset or null: not held for this.
   */
  usageHold?: string | null;
  /** The user started it by hand from a row held near the limit: that hold does not take it again. */
  noUsageHold?: boolean;
  /**
   * Held for the user's go (T-0400): it waits in the queue, takes no slot and nothing starts it until the user (or the
   * Dispatcher on their word) releases it. With afterTaskId it also waits for that merge. Cleared when it leaves the queue.
   */
  held?: boolean;
  /** Scheduled to start then (T-0484, shared/schedule.ts): held until that time, then released as by the user's go. Cleared with held. */
  startAt?: string | null;
  /** The steps its Worker planned and which are done (shared/steps.ts). Unset or null: the Worker gave none. */
  steps?: TaskStep[] | null;
  /** When it was paused (T-0494, shared/pause.ts); cleared when it is resumed. */
  pausedAt?: string | null;
  /** When the task began waiting for an answer or was paused, and whether it has since given its slot back (shared/slots.ts). */
  waitingSince?: string | null;
  slotReleased?: boolean;
  /** Effort the Dispatcher chose for this task; null = the Worker default. */
  effort?: Effort | null;
  /**
   * The account the task must run on (its id), when the Dispatcher named one (T-0334): it never moves to another
   * account, and waits while that one is off or at its limit. Unset: any account.
   */
  account?: string | null;
  mergedAt?: string | null;
  /** When GitHub merged its PR; mergedAt is when the app saw that, which may be after a deploy that has it (T-0694). */
  landedAt?: string | null;
  /** A local-only repository's task: the commit on the default branch its branch was merged as (T-0514, shared/localMerge.ts). */
  mergeCommit?: string | null;
  /**
   * A local-only repository's finished task: whether its branch has work the default branch does not (T-0601,
   * shared/localChain.ts). Read from git while other tasks wait on it; unset when nobody asked.
   */
  toMerge?: boolean;
  /** The Worker plans in read-only mode first; the user approves the plan in the decision inbox. */
  planFirst?: boolean;
  planApproved?: boolean;
  /** The task of a bot set to Report only (T-0345, shared/readOnly.ts): its Worker may only read; kept as it was made. */
  readOnly?: true;
  /** On an Ollama account: what its Worker runs without a permission card, in place of the account's setting (T-0403). */
  ollamaPermit?: OllamaPermit;
  /** The plan as the user approved it; unset before T-0307 and on tasks without a plan. */
  plan?: ApprovedPlan | null;
  /** Skills the Worker is told to use (shared/skills.ts): the user's picks, the repository's defaults, the Dispatcher's. */
  skills?: string[];
  /** Those of `skills` the Dispatcher added by itself, which the user did not pick. */
  skillsSuggested?: string[];
  /** What the task's turns cost (API-equivalent estimate) and their tokens, summed over every turn. */
  spend?: Spend;
  /** 2: `spend` was counted by the fixed meter (T-0495). Unset: the old count, which can hold a whole session's. */
  spendV?: number;
  /** The one recount of an old spend from transcripts (T-0532, shared/spendFix.ts); `was` keeps the count it replaced. */
  spendFix?: SpendFix;
  /** Its own budget in USD (API-equivalent), over the settings' default; unset: the default. */
  budgetUsd?: number;
  /** Its spend passed its budget (T-0495): marked on its card, told once. */
  overBudget?: boolean;
  /** Merge readiness of the open PR, from the PR monitor. */
  prChecks?: PrChecks | null;
  /** CI runs (GitHub Actions run IDs, or external checks) whose failure was already handled. */
  seenCiRuns?: string[];
  /** The head and base commits of the conflict last handed to the Worker, so one conflict is sent once. */
  conflictSeen?: string;
  /** Times the Worker was sent failed CI checks to fix. */
  ciFixAttempts?: number;
  /** Times the Worker was sent failed CI checks in all: ciFixAttempts starts over when the user says to keep fixing. Unset on tasks saved before this existed. */
  ciFixTotal?: number;
  /** Who a waiting task waits for, when it is the Dispatcher rather than the user. */
  waitingOn?: 'dispatcher' | null;
  /** Each status the task went through, oldest first (shared/retro.ts). Unset on tasks made before this existed. */
  history?: TaskMark[];
  /** Each amendment made before it started (T-0482, shared/amend.ts), oldest first: the prompt already holds the result. */
  amends?: TaskAmend[];
  /** The permissions asked for during the task, and the actions an allow-for-this-task rule let through (shared/retro.ts). */
  permissions?: PermissionMark[];
  /** Kinds of action the user allowed for the length of this task (shared/grants.ts). */
  grants?: { key: string; label: string }[];
  /** One of two attempts at the same task (shared/compare.ts): its group, and the attempt the user picked once they did. */
  compare?: { group: string; picked?: string | null };
  /** It failed because the user pressed Stop, not because of an error. Shown as stopped, not in red. */
  stopped?: boolean;
  /** Times in a row its session was ended from outside and resumed, since a turn last ended well (shared/crashRecovery.ts). */
  crashes?: number;
  /** Files its branch changes against the base, from git in its worktree, refreshed when its Worker's turn ends (code tasks). */
  changedFiles?: string[] | null;
  /** Tasks in progress that already changed files its prompt names, found when it was created (shared/overlap.ts). */
  overlaps?: TaskOverlap[] | null;
  /** The parts of the look its branch changes (T-0427, shared/uiOverlap.ts): stylesheet groups and visual screens, read with changedFiles. */
  uiParts?: string[] | null;
  /** Tasks in progress it shares those parts with, as its Worker and the Dispatcher were told (each part once). */
  uiOverlaps?: UiOverlap[] | null;
  /** What the Dispatcher pinned it to (T-0423, shared/requestScope.ts): the Worker reads it first. */
  scope?: { target: string; change: string; keep: string } | null;
  /** The feature or area it belongs to, as the Dispatcher labelled it (T-0444): the Today view groups by it (shared/today.ts). Unset before then. */
  topic?: string | null;
  /** The part of the product it changes, as the Dispatcher named it (T-0514): wins over the area of `change`. */
  area?: string | null;
  /** What it changes and where, in a few words, as the Today summary pass wrote it (T-0514, shared/today.ts). */
  change?: TaskChange | null;
  /** The task this one runs again (4B, shared/queue.ts rerunInput); waiting unassigned, it prefers that task's Worker. Not set for a duplicate on a new Worker. */
  rerunOf?: string | null;
  /** The finished code task this one follows up (T-0426, shared/followUp.ts): opened by the Worker's first new commit after it. */
  parentId?: string | null;
  /** The merged task this one reverts (T-0493, shared/revert.ts). */
  revertOf?: string | null;
  /** The task made to revert this one, the latest when there were more. */
  revertedBy?: string | null;
  /** The mock-up task it is built from, with the option the user picked there (T-0520, shared/mockupPick.ts). */
  mockupOf?: string | null;
  /** It was judged for a lesson card once (shared/lessons.ts); never again. */
  lessonChecked?: boolean;
  /** The bot whose run created it (shared/bots.ts); its Bot Home lists it. */
  botId?: string | null;
  /** The loop it belongs to, with the round and the step it joined (T-0686, shared/loops.ts). `pick`: the user picked it, or it follows such a task. */
  loop?: { id: string; round: number; step: number; pick?: boolean } | null;
  /** The user picked it from a loop's card once that loop was over, or it follows such a task: an ordinary task, linked for Today (T-0770). */
  loopPick?: { id: string; round: number };
  /** A loop's task only: what it cost by local day (USD, API-equivalent), for Today. Unset before T-0770. */
  spendDays?: Record<string, number>;
  /** A bot builder task (T-0315, shared/botBuild.ts): its Worker may try a bot package and propose it for approval. */
  role?: 'bot-builder' | null;
  /** The request it belongs to: the chat's card it is a row of. Unset on tasks made before T-0695. */
  request?: TaskRequest;
}

/** A request with everything it led to (T-0695, shared/requests.ts): the message, run or loop round it is, and its name. */
export interface TaskRequest { key: string; name?: string }

/** A task in progress whose branch already changes files a new task's prompt names. */
export interface TaskOverlap {
  taskId: string;
  files: string[];
}

/** A task in progress whose branch changes the same parts of the look (shared/uiOverlap.ts uiParts). */
export interface UiOverlap {
  taskId: string;
  parts: string[];
}

/**
 * Where a PR is in the merge queue (shared/mergeQueue.ts): in line, taking the base, waiting for its checks, running
 * the repository's tests and build on what would merge (T-0522; building: without the tests, the merge policy is build
 * only, T-0659), being merged.
 */
export type MergeQueuePhase = 'waiting' | 'updating' | 'checks' | 'testing' | 'building' | 'visual' | 'merging';

/**
 * Why a PR left the merge queue without being merged. tests: they failed on what would merge; testsError: they could
 * not run; visualError: its screens could not be compared, and the user is asked (T-0569); e2eError: the e2e files of
 * what it changes could not be run, and the user is asked (T-0570); build, buildError: the same as tests and testsError
 * for a run without tests (the merge policy is build only, T-0659).
 */
export type MergeQueueLeft = 'ciFailed' | 'conflict' | 'changes' | 'review' | 'worker' | 'timeout' | 'baseMoved' | 'updateFailed' | 'mergeFailed' | 'visual' | 'visualError' | 'tests' | 'testsError' | 'e2eError' | 'build' | 'buildError';

/**
 * What did not finish in a merge's checks (shared/mergeRetry.ts, T-0674). limit: a command over its time limit; ended:
 * one that ended with no exit code; restart: the app closed during the run; ci: GitHub's checks over the queue's wait.
 */
export interface UnfinishedCheck {
  by: 'limit' | 'ended' | 'restart' | 'ci';
  cmd?: string;
  minutes?: number;
  /** The test file its output says did not end. */
  file?: string;
  /** The last lines of its output. */
  out?: string;
}

/**
 * A card about a merge held because a check of it could not run (shared/mergeHold.ts): its screens could not be
 * compared (T-0569; no `kind`), the e2e files of what it changes could not be run (T-0570, 'e2e'), or its checks did
 * not finish twice (T-0674, 'unfinished').
 */
export interface MergeHold {
  taskId: string;
  /** The PR; '' for a local-only repository's branch. */
  prUrl: string;
  kind?: 'e2e' | 'unfinished';
  /** unfinished: the local-only branch and its repository, as on the entry. */
  branch?: string;
  repo?: string;
  /** unfinished: the branch it merges into, and what did not finish, for the Worker it may be handed to. */
  base?: string;
  stopped?: UnfinishedCheck;
}

/** A merge the queue made on its build alone, with no full run on the default branch since (shared/fullRun.ts, T-0675). */
export interface UntestedMerge {
  taskId: string;
  title: string;
  /** The PR, or for a local-only repository the commit on the default branch. */
  pr?: string;
  commit?: string;
  at: string;
}

/** What a full run found: the command that failed, the tests it named, and the task that repairs it. */
export interface FullRunFailure {
  cmd: string;
  tests: string[];
  /** The error lines of its output, for a command that names no tests. */
  lines?: string[];
  taskId: string;
}

/** A repository's full run after its build-only merges (shared/fullRun.ts, T-0675). It outlives the run, for its next one. */
export interface FullRun {
  /** The default branch before the first of `merges`: what the run compares with. */
  from: string;
  merges: UntestedMerge[];
  /** waiting: for the open work to end, or for its turn; testing: running now; asked: it did not finish, and a card asks. */
  phase: 'waiting' | 'testing' | 'asked';
  since: string;
  /** Tries that did not finish, one after another (shared/mergeRetry.ts). */
  unfinished?: number;
  /** The run going on, or the last one that did not finish: the commit it tests, and how many of `merges` that has. */
  commit?: string;
  taken?: number;
  /** The last commit a run gave a result for: never tested again. */
  tested?: string;
  /** `merges` were made while the last run went on. The checks are full again, and these still get a run of their own. */
  left?: true;
  /** asked: what did not finish, for the card and the repair task it may make. */
  stopped?: { detail: string; unfinished?: UnfinishedCheck };
  /** The last run's failure, until a run passes. */
  failure?: FullRunFailure;
}

/**
 * What the app has for a Worker about a finished task's work (shared/notices.ts, T-0674), kept in the state until it
 * reaches the Worker's session. review: PR comments; ci: failed checks; conflict: the PR conflicts with its base; queue:
 * the merge queue hands the work back, its `body` being the whole message (T-0522).
 */
export interface Notice {
  id: string;
  workerId: string;
  taskId: string;
  kind: 'review' | 'ci' | 'conflict' | 'queue';
  body: string;
  /** review: how many comments. */
  n?: number;
  /** queue: what stopped the merge was a conflict with the default branch. */
  conflict?: boolean;
  at: string;
  /** Its task was put back in the queue to take it (no free slot, a usage limit): the task's status before that. */
  from?: TaskStatus;
}

/** One PR in the merge queue, or one that left it and still says why. */
export interface MergeQueueEntry {
  taskId: string;
  /** The PR; '' for a local-only repository's branch (`branch`). */
  prUrl: string;
  /** A local-only repository's task branch, squash-merged into its default branch (T-0522). */
  branch?: string;
  /** That branch's repository. */
  repo?: string;
  /** Its Worker asked for the merge (request_merge): it waits while that Worker's turn goes on, and others pass it. */
  requested?: boolean;
  phase: MergeQueuePhase;
  /** When the phase began, which its time limits count from. */
  since: string;
  /** The head commit before the base was last taken into the branch: checks on it no longer count. */
  updatedFrom?: string | null;
  /** Times the base was taken into the branch. */
  updates?: number;
  /** The PR had checks before the base was taken, so the new head is not merged before its own appear. */
  expectChecks?: boolean;
  /** Those checks by name: the new head is not merged on the first of them alone while the others have yet to start. */
  expectNames?: string[];
  /** Times in a row GitHub refused to take the base in for a reason other than a conflict. */
  fails?: number;
  /** Tries of its checks that did not finish since it joined the line (shared/mergeRetry.ts, T-0674). */
  unfinished?: number;
  /**
   * A local-only branch: the commit its default branch is being moved to, and since when (shared/queueRecovery.ts).
   * buildOnly: that commit was checked without tests (the merge policy was build only, T-0659).
   */
  moving?: { commit: string; at: string; buildOnly?: boolean } | null;
  /** A PR being merged into the default branch on its build alone: that branch before the merge (shared/fullRun.ts, T-0675). */
  untestedFrom?: string;
  /** The user said to merge it though its screens could not be compared (T-0569): no screen check for this entry. */
  noVisual?: boolean;
  /** The user said to merge it though its e2e files could not be run (T-0570): its tests and build run without them. */
  noE2e?: boolean;
  /** Its PR gets its screens compared before the merge (T-0427), known from the queue's first read of it (T-0839). */
  screens?: boolean;
  /** What runs on it in place of the tests: the build alone (T-0659), or nothing, as the repository has no such script. */
  runs?: 'build' | 'none';
  /** What was not run on it, as the same content had passed in the queue before (T-0880, shared/checkReuse.ts). */
  reused?: { tests?: boolean; screens?: boolean };
  left?: { why: MergeQueueLeft; at: string; detail?: string } | null;
}

/** A status a task entered, and when. on: a waiting task waits for the Dispatcher, not the user. */
export interface TaskMark {
  status: TaskStatus;
  at: string;
  on?: 'dispatcher';
}

/** One amendment of a task that had not started (shared/amend.ts): when, by whom, what changed and the text added. */
export interface TaskAmend {
  at: string;
  by: 'dispatcher' | 'user';
  fields: string[];
  added?: string;
  replaced?: boolean;
}

/** A permission asked for during a task: the action, when it was asked and answered, and the answer (ALLOW, ALLOW_TASK, DENY or the user's note), or GRANT_USED with no answer time for an action a rule let through. */
export interface PermissionMark {
  at: string;
  answeredAt: string | null;
  code: string;
  answer: string;
  /** Settled while the user was away: not the user's own answer. */
  away?: true;
}

/** Is the open PR ready to merge: CI, conflicts and review. */
export interface PrChecks {
  /** none: the PR has no checks. failing wins over pending. */
  ci: 'passing' | 'failing' | 'pending' | 'none';
  /** Names of the failed checks. */
  failed: string[];
  conflicts: boolean;
  /** GitHub's review decision; null when the branch needs no review. */
  review: 'approved' | 'changes' | 'required' | null;
  /** Failing: some other check is still running (failing wins over pending in `ci`). */
  running?: boolean;
  /** Failed checks that fail on main the same way (shared/ciBaseline.ts, T-0424): they do not hold the merge. */
  onMain?: string[];
  /** Failed checks not compared with main yet: their run is still going. */
  reading?: string[];
  /** The merge policy lets this PR merge whatever its CI says (shared/mergePolicy.ts): for its task, or for today. */
  waived?: 'task' | 'today';
}

/**
 * What the merge queue runs on what would merge (shared/mergePolicy.ts, T-0659): full (typecheck, lint, tests, build,
 * the e2e files of the change, the screen comparison), or build only (typecheck, lint, build).
 */
export type MergeChecks = 'full' | 'build';

/**
 * The merge policy's checks of one repository, or of all (`repo` null). Build only holds until it is set back, or until
 * the app has run the full checks once after the last merge (`by` app; shared/fullRun.ts, T-0675).
 */
export interface ChecksPolicy {
  scope: 'checks';
  repo: string | null;
  checks: MergeChecks;
  by: 'user' | 'dispatcher' | 'app';
  at: string;
}

/** One entry of the merge policy: a CI waiver, or which checks the merge queue runs. */
export type MergePolicy = CiWaiver | ChecksPolicy;

/** A CI waiver of the merge policy (shared/mergePolicy.ts, T-0424). */
export interface CiWaiver {
  /** task: the PR of one task (also one opened later); today: every PR until the end of the day. */
  scope: 'task' | 'today';
  taskId?: string;
  /** When it ends (ISO): today's at the end of the day; a task's when its PR is merged or closed, or after TASK_WAIVER_DAYS. */
  until: string;
  /** Who set it: the user's button, or the Dispatcher on the user's word. */
  by: 'user' | 'dispatcher';
  at: string;
}

/** recommended: the option the asker recommends (shared/recommend.ts); it comes first. Unset on older decisions. */
export interface DecisionOption { label: string; description?: string; recommended?: boolean }

/**
 * Something to read before deciding (T-0366, shared/decisionRefs.ts): a page by its URL or a file by its absolute
 * path, with the name its asker gave it, for one option (its label) or, without `option`, for the whole question.
 */
export interface DecisionRef { url?: string; path?: string; name?: string; option?: string }

/**
 * One question of a card that asks several (T-0500, shared/decisionParts.ts): its short key ("L3"), its text, its
 * options (the recommended one first), its refs, the user's pick so far (null until picked) and the words they wrote on
 * it (T-0682, shared/opinion.ts).
 */
export interface DecisionPart { key: string; question: string; options: DecisionOption[]; answer: string | null; say?: string; refs?: DecisionRef[] }

export interface Decision {
  id: string;
  source: 'permission' | 'question' | 'dispatcher' | 'plan' | 'bot';
  workerId: string | null;
  taskId: string | null;
  title: string;
  detail: string;
  code: string | null;
  options: DecisionOption[];
  /** question: the AskUserQuestion text, used as the key when answering */
  questionKey: string | null;
  status: 'pending' | 'answered';
  answer: string | null;
  /** question, dispatcher: the option marked while words are being written, not sent yet (T-0682). */
  pick?: string;
  /**
   * The user's own words (T-0682): while it waits, what is written so far on its one question or on the summary of
   * several; once answered, what they wrote with the option in `answer`. Words alone are the answer itself.
   */
  say?: string;
  createdAt: string;
  answeredAt: string | null;
  /** plan: the plan's WHAT / HOW / OUTPUT lines, shown on the card above the collapsed plan. */
  summary?: PlanSummary | null;
  /** plan: its steps, files, checks, scope and questions, when it is in the structured form; unset on older ones. */
  doc?: PlanDoc | null;
  /** Why the user is asked (src/shared/askWhy.ts). The card, the sidebar row and the OS notification all show it. Unset on older decisions. */
  reason?: DecisionReason | null;
  /**
   * permission: what the action is for, in one line: the task's current plan step and the Worker's last words before
   * asking (askWhy.ts permissionPurpose). Unset when neither is known, and the card then shows no line for it.
   */
  purpose?: string | null;
  /** The card's one-line fields (src/shared/brief.ts), set when it is asked; older decisions get them from the fields above. */
  brief?: DecisionBrief | null;
  /** ci: the PR monitor asks whether to keep fixing CI. It is kept over a restart and waited for again. */
  kind?: 'ci';
  /** dispatcher: its chat messages from the turn that posted it; a reply to one answers it (shared/chatAnswer.ts). */
  msgs?: string[];
  /**
   * dispatcher: whether only the user may decide it, even while away (request_decision's needs_user, T-0335). Unset on
   * cards from before it could be said, which wait for the user as before.
   */
  userOnly?: boolean;
  /** Settled while the user was away (shared/awayMode.ts): by the policy as it stands, or judged by the Dispatcher with its reason. */
  away?: AwayMark | null;
  /** bot: the package a bot builder proposes (T-0315). Approved only on the desktop. */
  bot?: BotProposal | null;
  /** question, dispatcher: what to read before deciding (T-0366). Unset on older decisions and when there is none. */
  refs?: DecisionRef[] | null;
  /** dispatcher: the saved script run_script asks to run (T-0486); it runs on the run answer only, as shown here. */
  script?: Pick<ShellScript, 'id' | 'name' | 'repo' | 'cmd'> | null;
  /** dispatcher: update_app asks to update the app to main (T-0519); it starts on the user's own yes only. */
  appUpdate?: UpdateAsk | null;
  /** dispatcher: the merge queue asks about a merge whose checks could not run or finish (T-0569, T-0674); the user's own answer only. */
  mergeHold?: MergeHold | null;
  /** dispatcher: the full run of this repository did not finish on this commit (T-0675); the user's own answer only. */
  fullRun?: { repo: string; commit: string } | null;
  /** dispatcher: the start card of a loop (T-0687, shared/loopStart.ts); it starts on the user's own press only, as the card then reads. */
  loopStart?: LoopStart | null;
  /** dispatcher: a command to keep, a removal or a guarded setting it proposes (T-0881, shared/changeCard.ts); in place on the user's own press only, as shown here. */
  change?: ChangeAsk | null;
  /** dispatcher: the app's command the card is from (T-0877, shared/ideSkills.ts) and its copy of memory, told again with the answer. */
  ideCommand?: { name: string; backup: string } | null;
  /** dispatcher: the questions of a card that asks several, answered one at a time (T-0500); `options` is then empty. */
  parts?: DecisionPart[];
  /** parts: the step the card shows, 0…parts.length - 1 a question, parts.length the summary before sending. */
  step?: number;
  /** dispatcher: settled with its default option when no answer came by then (T-0513, shared/decisionDeadline.ts). */
  deadline?: DecisionDeadline | null;
  /** dispatcher: the mock-up task whose options it shows (T-0520, shared/mockupPick.ts): its answer goes to the code task built from it. */
  mockupTask?: string | null;
  /** dispatcher: the request it was asked in (T-0695): the tasks made from its answer join it. */
  request?: TaskRequest;
}

/** When a card settles by itself and with what: `option` a label, null the recommended one; `hit` once it did. */
export interface DecisionDeadline { at: string; option: string | null; hit?: boolean }

/** A bot package proposed for approval (T-0315, shared/botBuild.ts): what it would make or change, side by side. */
export interface BotProposal {
  /** The bot it changes; null makes a new one. */
  botId: string | null;
  name: string;
  repo: string;
  job: string;
  /** The version it would become, and the one it replaces (null for a first version). */
  version: number;
  from: number | null;
  /** Where the proposed files wait for the answer (main/botBuild.ts). */
  dir: string;
  /** The hash of those files as the card shows them: what Approve installs, or nothing (T-0321; unset on older cards). */
  sha256?: string;
  /** Settings side by side (shared/botBuild.ts proposalRows). */
  rows: BotProposalRow[];
  files: BotProposalFile[];
  /** Secrets the manifest names, and whether each has a value yet. */
  secrets: { name: string; set: boolean }[];
  /** Its required programs not on this computer's PATH when the card was made (T-0340; unset on older cards). */
  cli?: string[];
  /** After the answer: the version installed, or why it could not be. */
  installed?: number | null;
  error?: string | null;
}

export interface BotProposalRow { key: string; before: string | null; after: string; changed: boolean }

/** A file of the proposal: its text before (null when new, cut at BOT_FILE_MAX characters) and after, whole (a longer one is not proposed). */
export interface BotProposalFile { name: string; before: string | null; after: string }

/** Who settled a decision while the user was away. `judging`: the Dispatcher is deciding it now. */
export interface AwayMark {
  by: 'rule' | 'dispatcher';
  reason?: string | null;
  judging?: boolean;
  /** A permission refused because only the user may allow it (T-0717). */
  userOnly?: true;
  /** The locked kind of action it was refused as (AwayLock, shared/awayMode.ts). */
  lock?: string;
}

/** One decision settled while the user was away, kept for the return digest (shared/awayMode.ts). */
export interface AwayEntry {
  /** The decision's id. */
  id: string;
  source: Decision['source'];
  workerId: string | null;
  taskId: string | null;
  title: string;
  code: string | null;
  at: string;
  by: 'rule' | 'dispatcher';
  answer: string;
  /** The Dispatcher's one-line reason, or why the rules refused it. */
  reason: string | null;
  /** Refused because only the user may allow it: first in the digest. */
  userOnly?: true;
}

/** One stretch of Away: when it began and ends, what was settled and what was held for the user. */
export interface AwayRun {
  since: string;
  /** When it ends by itself; null: when the user turns it off. */
  until: string | null;
  /** When it ended; unset while it runs. */
  endedAt?: string | null;
  handled: AwayEntry[];
  /** Decisions that came in and wait for the user. */
  held: string[];
  /** When the user last wrote or answered at the desk during the run: they may be back without turning it off. */
  here?: string | null;
}

/** Away mode for the window: the run now, the last one not yet marked seen, and whether a usage limit pauses it. */
export interface AwayView {
  on: AwayRun | null;
  last: AwayRun | null;
  paused: boolean;
}

/** Why a decision needs the user, in one or two short sentences. */
export interface DecisionReason {
  /** What is asked: who, which task, which action. */
  what: string;
  /** Why it is not decided without the user, and what it risks or affects. */
  why: string;
}

/** A risk class a permission card shows as a badge: from the command itself, or an always-ask rule (with its label). */
export type RiskTag = 'read' | 'write' | 'network' | 'delete' | 'rule' | 'unknown';

/** Plain text, each field whole up to BRIEF_KEEP characters (src/shared/brief.ts); the card clamps it. An empty one is not shown. */
export interface DecisionBrief {
  what: string;
  why: string;
  risk: string;
  /** What comes of it: a plan's OUTPUT, the Dispatcher's outcome. */
  out?: string;
  /** permission: why it came to the user, not decided on its own (an always-ask rule, a path outside, auto mode unsure). */
  asked?: string;
  /** permission: the task's current plan step, "n/total · title". */
  step?: string;
  /** Fields the small model wrote because the Worker gave none (src/main/agents/permissionGuess.ts); the card marks them. */
  guessed?: ('why' | 'out')[];
  /** The small model is still writing the why. */
  guessing?: boolean;
  /** permission: risk badges in order, strongest first. */
  tags?: { kind: RiskTag; label?: string; tip?: string }[];
}

/** Three one-sentence lines at the top of a plan-first plan (src/shared/plan.ts). */
export interface PlanSummary {
  what: string;
  how: string;
  output: string;
  /** An optional RISK line: what could go wrong or is hard to undo. */
  risk?: string;
  /** The Worker left the lines out even when asked; these were pulled from the plan text. */
  auto?: boolean;
}

/** Lines a plan expects to add and remove, as the Worker estimated them. */
export interface PlanSize {
  add: number;
  del: number;
}

/** One step of a structured plan (`### N. title` under `## Steps`, src/shared/plan.ts planDoc). */
export interface PlanStepDoc {
  title: string;
  files: string[];
  change: string;
  why: string;
  test: string;
  size: PlanSize | null;
}

/** A plan in the structured form Workers are told to write: its steps, and the lists under them. */
export interface PlanDoc {
  steps: PlanStepDoc[];
  verify: string[];
  outOfScope: string[];
  questions: string[];
  /** Every step's files, once each, in order. */
  files: string[];
  /** The steps' sizes added up; null when no step gives one. */
  size: PlanSize | null;
}

/** The plan the user approved, kept on its task after the decision is pruned. */
export interface ApprovedPlan {
  text: string;
  summary: PlanSummary | null;
  doc: PlanDoc | null;
  approvedAt: string;
}

/** Answer values for permission decisions. The renderer shows localized labels. */
export const ALLOW = 'allow';
export const DENY = 'deny';
/** Allow, and do not ask again for the same kind of action until this task ends (shared/grants.ts). */
export const ALLOW_TASK = 'allow-task';
/** A PermissionMark for an action an allow-for-this-task rule let through without asking. */
export const GRANT_USED = 'grant-used';

export interface AutoAnswer {
  id: string;
  workerId: string;
  question: string;
  answer: string;
  basis: string;
  createdAt: string;
  corrected: { answer: string; scope: 'once' | 'preference'; at: string } | null;
  cleared: boolean;
}

/** A fact worth remembering, drawn from a decision answer or a correction, waiting for the user's OK. */
export interface MemorySuggestion {
  id: string;
  /** One card per key: the task id, or the decision id when there is no task. */
  key: string;
  taskId: string | null;
  workerId: string | null;
  repo: string | null;
  scope: 'preference' | 'repo';
  text: string;
  /** Why it is worth keeping, in the UI language. */
  reason: string;
  /** Saved with the fact: task, Worker and the decision or correction it came from. */
  source: string;
  status: 'pending' | 'saved' | 'dismissed';
  createdAt: string;
  /** A lesson from a task that got stuck (shared/lessons.ts), counted against the daily cap. */
  lesson?: boolean;
  /** The saved entry most like it (shared/memoryEdit.ts nearEntry), which Replace takes the place of (T-0393). */
  near?: string;
}

/** A "Save as a skill?" card (T-0875, shared/skillSuggest.ts), kept once answered so its kind of work is not offered again. */
export interface SkillOffer {
  id: string;
  /** The skill's name; with `use`, that of the one there is already. */
  name: string;
  /** What it does, in one line. */
  desc: string;
  /** An existing skill does this work: the card only names it. */
  use?: boolean;
  /** The draft SKILL.md; '' once answered. */
  md: string;
  /** The messages it comes from, and what they asked for (newest first; none once answered). */
  msgs: string[];
  asks: { at: string; text: string }[];
  status: 'pending' | 'saved' | 'dismissed';
  createdAt: string;
}

/** The checks for repeated requests and their cards. */
export interface SkillSuggestState { checks: { at: string; msgs: string[] }[]; offers: SkillOffer[] }

export type ChatKind ='user' | 'dispatcher' | 'event' | 'result' | 'auto' | 'decision' | 'error' | 'shell';

/**
 * A line the user ran from the chat with "!" (main/shell.ts): where, how it ended, and the end of its output.
 * `sent`: the hand-over to the Dispatcher. 'wait' while it runs, 'queued' once it ended and waits for the
 * Dispatcher's next turn, 'sent' when a turn took it, 'off' when it was stopped (a stopped run is not sent).
 */
export interface ShellRun {
  cmd: string;
  /** Where it ran: a repository's name, or '' for the IDE home. */
  repo: string;
  running: boolean;
  stopped: boolean;
  code: number | null;
  startedAt: string;
  ms: number;
  /** The last SHELL_KEEP lines of the output. */
  out: string;
  /** Lines of output in all. */
  lines: number;
  /** The lines of `out` that came from stderr, by their index in it (shared/shell.ts errRows). */
  err?: number[];
  sent: 'wait' | 'queued' | 'sent' | 'off';
  /** While it runs: it takes what the user types in its card (T-0870), and what it seems to wait for (shared/shellInput.ts). */
  input?: true;
  asks?: RunAsks;
  /** The saved script's name, when it was one (shared/scripts.ts). */
  script?: string;
  /** When it ends, the Dispatcher takes a turn for its result (Settings shellAsk when it started); else it goes with the next message. */
  ask?: boolean;
  /** Where its result goes when it ends (shared/shellRelay.ts): a Worker's id (and the Dispatcher), 'dispatcher' or 'none'. */
  to?: string;
  /** The Worker in `to` gets it only if the run fails (Settings shellRelay 'failed'); a pick on the chip clears it. */
  onFail?: true;
  /** The folder it ran in, and the branch checked out there as it started (T-0320). */
  cwd?: string;
  branch?: string;
  /** It ran in this Worker's worktree, not in the repository's main checkout. */
  worktree?: string;
  /** The Worker it went to as it ended (shared/shellRelay.ts RelayState). */
  relay?: { worker: string; state: RelayState };
  /**
   * The repository's after-merge script (shared/afterMerge.ts): the repository and task whose merge it was for, the PR,
   * and the runs of that day out of the limit. `notRun`: it did not run, and why; the block has no output.
   */
  merge?: { repo: string; task: string; pr?: string; n: number; limit: number; notRun?: 'changed' | 'paused' | 'limit' };
}

/** A file an after-merge command names (shared/afterMerge.ts namedPaths): what it held when it was read. */
export interface AfterMergeFile {
  /** As the command writes it. */
  path: string;
  /** SHA-256 of the file in the folder the script runs in; null when it is not a file there. */
  tree: string | null;
  /** Its blob in the repository's default branch as merged; null outside the repository or not in that tree. */
  merged: string | null;
}

/**
 * A repository's after-merge script as the user approved it (shared/afterMerge.ts). It is a copy, kept apart from the
 * saved script, so an edit of the script does not carry the approval over.
 */
export interface AfterMerge {
  /** The saved script it was approved for. */
  scriptId: string;
  name: string;
  /** The command text, the script's folder ('' for the IDE home) and where that folder was, as approved. */
  cmd: string;
  folder: string;
  cwd: string;
  /** The files the command names, as they were. */
  files: AfterMergeFile[];
  /** Runs a day. */
  limit: number;
  approvedAt: string;
  /** Runs started on `day`. */
  runs?: { day: string; n: number };
  last?: { at: string; code: number | null; stopped?: true };
  /** A failed run paused it; only the user resumes. */
  paused?: { at: string; code: number | null; pr?: string };
  /** What a merge found changed, and when: the named files, or (`why`) where the folder is or a merged state not read. */
  changed?: { at: string; files: string[]; why?: 'folder' | 'unread' };
  /** Merges handled, by key (newest last). */
  seen: string[];
  /** The cause the last "not run" block was posted for. */
  said?: string;
}

/** A "!" run's result as a Worker's conversation shows it (shared/shellRelay.ts relayLog). */
export interface ShellRelayLog {
  cmd: string;
  repo: string;
  code: number | null;
  ms: number;
  /** Its last lines. */
  out: string;
  lines: number;
  script?: string;
  /** It ran in this Worker's worktree. */
  worktree?: string;
}

/** Who a chat message is from, when not the user or the Dispatcher itself (shared/sender.ts). `name`: a bot's, or an automation's own. */
export interface ChatSender {
  kind: 'auto' | 'bot';
  name?: string;
}

/**
 * An answered decision as its line shows it (T-0694, shared/decisionLine.ts): the question, then each question's answer in
 * words ('' for none; `q` is '' on a card with one question). `by`: the app answered for the user.
 */
export interface DecisionSaid { q: string; a: { q: string; pick: string }[]; note?: string; by?: 'away' | 'deadline'; worker?: string; task?: string }

export interface ChatItem {
  id: string;
  ts: string;
  kind: ChatKind;
  text: string;
  /** result card: task id, auto: auto-answer id */
  ref?: string;
  /** result card: the links its own report named (shared/linkify.ts cardLinks); unset on cards saved before T-0263. */
  links?: string[];
  /** The thread this message is a reply in: its root's chat id, or a task id for that task's report (shared/thread.ts). */
  replyTo?: string;
  /** kind 'shell': the run. */
  shell?: ShellRun;
  /** 'handout': a Worker made or a task handed out (ref: the task), folded with its neighbours (shared/handouts.ts). */
  sub?: 'handout';
  /** An event's parts, drawn as one row and folded with its neighbours (shared/chatEvents.ts). */
  ev?: ChatEv;
  /** kind 'decision': its parts. Lines saved before T-0694 have none and show their sentence. */
  said?: DecisionSaid;
  cleared?: boolean;
  /** kind 'user': sent from the phone (decision 250). */
  via?: 'telegram';
  /** kind 'user': an automation or a bot sent it, not the user. kind 'dispatcher': said as this bot. Unset on older messages (T-0650). */
  by?: ChatSender;
  /** A user message sent with chips over its text: the skills picked (shared/preset.ts). */
  preset?: MessagePreset;
  /** kind 'dispatcher': its reply buttons, while they can be pressed (T-0871, shared/suggestedReplies.ts). */
  replies?: SuggestedReply[];
}

export interface WorkerLogItem {
  ts: string;
  from: 'dispatcher' | 'worker' | 'user' | 'event' | 'auto';
  text: string;
  /** The task a set_steps or step_done event wrote to. */
  task?: string;
  /** A user's message sent with "forward to the Dispatcher" on (T-0219). */
  fwd?: true;
  /** A "!" run's result the Dispatcher passed on (T-0314); `text` is what the Worker was sent. */
  shell?: ShellRelayLog;
}

/** A page of a Worker's log: `items` are lines `start` to `start + items.length` of its `total` (decision 85). */
export interface LogPage { items: WorkerLogItem[]; start: number; total: number }

export type SoundName = 'chime' | 'bell' | 'ping' | 'soft' | 'none' | 'custom';

export type { SettingsView };

/** What Settings shows about the user's Claude Code setup. */
export interface ClaudeInfo { home: string; rules: string[]; memoryHome: string }

/** A model the account can use, from the API's model list. */
export interface ModelInfo { id: string; name: string; created: string; provider?: Provider; /** Ollama: the most context the model supports. */ ctx?: number | null }
/** The model list and when it was last read; error is the last failed refresh, if any. */
export interface ModelList { models: ModelInfo[]; fetchedAt: string | null; error: string | null }

/** What sets an automation off: a time every day (local, "HH:MM"; on weekdays only if asked), or a PR being merged. */
/** A GitHub event an automation can wait for (shared/automations.ts). */
export type AutoEventKind = 'merged' | 'ciFailed' | 'prOpened' | 'reviewRequested' | 'issueLabel' | 'prComment' | 'mergeConflict' | 'securityAlert';

export type AutoTrigger =
  | { kind: 'daily'; time: string; weekdays: boolean }
  /** Once a week on `day` (0 Sunday – 6 Saturday) at `time`. */
  | { kind: 'weekly'; time: string; day: number }
  | { kind: 'every'; hours: number }
  /** An event; `repo`, `branch` and `label` narrow it (unset: any). */
  | { kind: AutoEventKind; repo?: string; branch?: string; label?: string };

/** Work the Dispatcher is handed by itself (shared/automations.ts). */
export interface Automation {
  id: string;
  title: string;
  /** What the Dispatcher is asked to do. */
  prompt: string;
  trigger: AutoTrigger;
  enabled: boolean;
  lastRunAt: string | null;
  /** The chat message the last run handed the Dispatcher, so "Last run" can show it. */
  lastRunChatId?: string;
  /** When a scheduled one runs next; null for an event trigger. */
  nextRunAt: string | null;
  /** At most this many runs a local day; null or unset: no limit. */
  maxPerDay?: number | null;
  /** How many times it ran on `day` (local "YYYY-MM-DD"). */
  runs?: { day: string; n: number };
  createdAt: string;
  /** The bot this automation is a trigger of (shared/bots.ts): it fires as that bot, and not while the bot is paused. */
  botId?: string;
}

/** What ends a loop (T-0686, shared/loops.ts), as the user gave it: at least one. usd: the API-equivalent estimate. */
export interface LoopLimits { rounds?: number; until?: string; usd?: number }

/**
 * What a loop starts with, as its start card shows it and the user changes it there (T-0687). `bad`: what stands in the
 * end time's field when it is no time ahead. `rev`: goes up when start_loop changes the card, so the fields are drawn anew.
 */
export interface LoopStart { title: string; repo: string; steps: string[]; limits: LoopLimits; bad?: string; rev?: number }

/** running; paused: nothing of it goes on; ending: what runs finishes and nothing new starts; ended. */
export type LoopState = 'running' | 'paused' | 'ending' | 'ended';

/**
 * Why a loop ends or is paused. rounds, until, usd: that limit; nothing: no work worth doing left; noMerge: two rounds
 * in a row with nothing merged; user: the user stopped or paused it; failed: a task failed twice; error: its message
 * did not get through; repo: its repository is no longer registered.
 */
export type LoopWhy = 'rounds' | 'until' | 'usd' | 'nothing' | 'noMerge' | 'user' | 'failed' | 'error' | 'repo';

/** A proposal the Dispatcher turned down or left out in a round, with its reason. */
export interface LoopNote { title: string; why: string }

export interface LoopRound { n: number; startedAt: string; endedAt: string | null; rejected?: LoopNote[]; skipped?: LoopNote[]; /** What the Dispatcher's own turns in it cost by local day (USD, API-equivalent). Unset before T-0770. */ turnUsd?: Record<string, number> }

/** A decision card a loop posted: its question and the answer once it came (a card itself is deleted a day after). */
export interface LoopCard { id: string; round: number; title: string; answer?: string | null }

/** Repeating work in rounds (T-0686): each step's text goes to the Dispatcher in turn, once the step before is over. */
export interface Loop {
  repo: string;
  /** What each step asks for, in the user's words. */
  steps: string[];
  limits: LoopLimits;
  state: LoopState;
  why: LoopWhy | null;
  /** The step of the round it is at, from 0. */
  step: number;
  /** The step's message: due to be sent, with the Dispatcher, or answered (its tasks are then waited for). */
  turn: 'due' | 'sent' | 'done';
  /** Times in a row the step's message got no answer. */
  tries: number;
  /** The step's message was sent before and its turn did not end: the next one says so. */
  again?: boolean;
  /** Every round, the one under way last. */
  rounds: LoopRound[];
  cards: LoopCard[];
  /** Stop once this round is over. */
  stopAfter?: boolean;
  /** The Dispatcher found nothing worth doing: it ends with this round. */
  nothing?: boolean;
  /** The tasks its pause stopped, which its resume goes on with. */
  paused?: string[];
  /** The failed tasks the user was already asked about. */
  asked?: string[];
  /** The failed tasks the app could not run again: they count as failed twice. */
  noRetry?: string[];
  /** The card that asked whether to go on (why failed or error); kept once answered. */
  ask?: string;
  /** What the Dispatcher's own turns for it cost, besides its tasks (USD, API-equivalent). */
  turnUsd?: number;
  endedAt?: string | null;
  /** Over, and the user put its card in the sidebar away (T-0687). */
  hidden?: boolean;
}

/** A loop is an automation set off by its own rounds: kept in the same list, sent the same way. */
export interface LoopAuto extends Omit<Automation, 'trigger'> { trigger: { kind: 'round' }; loop: Loop }

/** A loop as the window and the Dispatcher's list_loops read it (shared/loops.ts loopView). */
export interface LoopView {
  id: string;
  title: string;
  repo: string;
  steps: string[];
  limits: LoopLimits;
  state: LoopState;
  why: LoopWhy | null;
  stopAfter: boolean;
  /** The round under way (or the last one), from 1, and its step, from 0. */
  round: number;
  step: number;
  /** What it does now: its message is with the Dispatcher, its tasks are under way, or neither. */
  doing: 'turn' | 'tasks' | null;
  /** Everything it cost so far, its tasks and the Dispatcher's turns (USD, API-equivalent). */
  usd: number;
  createdAt: string;
  endedAt: string | null;
  /** Each round, oldest first: its task ids and what they cost. */
  rounds: (LoopRound & { tasks: string[]; usd: number })[];
  /** Its decision cards not answered yet. */
  waiting: LoopCard[];
  /** The open card that asks whether to go on after a problem; null when none waits. */
  ask: string | null;
  /** Its card in the sidebar was put away. */
  hidden: boolean;
}

/**
 * How a bot's tasks run: the Workers' own modes. auto: as any task; plan: the Worker plans first and the user approves;
 * report: the Worker only reads and reports (T-0345, Task.readOnly).
 */
export type BotPermission = 'auto' | 'plan' | 'report';

/** The templates a new bot can start from (shared/bots.ts BOT_TEMPLATES); 'custom' starts empty. */
export type BotTemplateId = 'ciWatch' | 'prReview' | 'release' | 'issueTriage' | 'deps' | 'security' | 'docs' | 'stalePrs' | 'digest' | 'custom';

/**
 * A bot (T-0317): a standing job on one repository that the Dispatcher does when one of its triggers fires, with its
 * own memory file. Its triggers are automations with its `botId`; the tasks it hands to Workers carry it too.
 */
export interface Bot {
  id: string;
  /** Lower-case words joined by "-" (shared/bots.ts cleanBotName); names its memory file bots/<name>.md. */
  name: string;
  /** A registered repository's name. */
  repo: string;
  /** What the bot does, in the user's words: the Dispatcher is told it each time the bot runs. */
  job: string;
  permission: BotPermission;
  /** The model its tasks run on (T-0341); unset or null: the Worker model of the settings. */
  model?: string | null;
  /** A shell command run before each scheduled or event run (T-0345): a run whose precheck fails is skipped. */
  precheck?: string | null;
  /** Its runs' results go to the phone (when Telegram is connected). */
  telegram: boolean;
  /** Paused: its triggers do not fire. */
  paused: boolean;
  template: BotTemplateId;
  createdAt: string;
  /** Its script watch (T-0312, shared/botWatch.ts); none for a bot that only has triggers. */
  watch?: BotWatch;
  /** Its triggers' runs (T-0339), newest first and at most BOT_RUNS_KEEP: a Dispatcher turn each. */
  runs?: BotRun[];
  /** Its memory file's tidies (T-0346): the nightly switch, the last tidied and the last nightly try. */
  memory?: BotMemoryState;
}

/** A bot's trigger fired and the Dispatcher's turn for it ended (T-0339). */
export interface BotRun {
  /** When it fired and when its turn ended. */
  at: string;
  end: string;
  /** The automation that fired, and its chat message. */
  auto: string;
  chat: string;
  /** The turn ended well (not stopped, not an error). */
  ok: boolean;
  /** The user asked the bot from its home (T-0347): no trigger fired; `auto` is ''. */
  ask?: true;
  /**
   * Its precheck failed (T-0345), so no turn ran: its exit (null when it timed out or did not start) and its last
   * lines. `ok` is false and `chat` empty.
   */
  skipped?: { exit: number | null; tail: string };
}

/** Bots whose run waits for a usage limit to reset or for an account to be switched on (T-0339), and until when. */
export interface BotWait { bots: string[]; until: string | null; off: boolean }

/**
 * A bot's script watch (T-0312): the approved package folder bots/<name>/v<version> in the IDE home, its hash, and
 * how its runs go. Secret values are not here (main/botWatch.ts keeps them apart, encrypted).
 */
export interface BotWatch {
  version: number;
  /** sha256 of every file in the version folder (paths and contents) as approved: any file changed, added or taken away stops the watch. */
  sha256: string;
  nextRunAt: string | null;
  lastRunAt?: string | null;
  /** The output's hash at the last analysis (or the first run): what a change is measured against. */
  baseHash?: string | null;
  /** Runs failed in a row. */
  fails?: number;
  /** The files no longer match the approved hash: not run until a version is approved again. */
  blocked?: boolean;
  /** Something to analyze waits for the cooldown or the next day. */
  pending?: boolean;
  analyses?: { day: string; n: number };
  /** Secrets its manifest names that have no value kept (T-0339): it does not run until they have one. */
  missing?: string[];
  /** Programs its manifest requires that are not on the PATH (T-0647): it does not run by its timer until they are. */
  noCli?: string[];
  /** Minutes between its runs, as its manifest says (T-0647). */
  every?: number;
  lastAnalysisAt?: string | null;
  /** What each MCP server of its manifest last answered (T-0344): status and tools, no secret. */
  mcp?: Record<string, McpSeen>;
  /** The user's tool switches, by server and tool (T-0344): they win over the default (listed in bot.json and read-only). */
  mcpTools?: Record<string, Record<string, boolean>>;
}

/** A repository's run command going in a Worker's worktree, or its last output once it ended. */
export interface RunView {
  workerId: string;
  running: boolean;
  /** The user stopped it; its exit code then says nothing. */
  stopped?: boolean;
  /** Exit code once it ended. */
  code: number | null;
  /** The end of its output. */
  tail: string;
  /** The first local address it printed, to open in a browser. */
  url: string | null;
  startedAt: string;
  /** The port it was given in PORT, when the repository sets a base port. */
  port?: number;
  /** The Worker's own port, when something else held it and the run got the next free one. */
  busyPort?: number;
}

export interface AppState {
  ready: boolean;
  /** The computer's logical processors. */
  cores: number;
  /** A repository being added, with git's last progress line (src/main/repos.ts). */
  repoAdding?: { name: string; progress: string } | null;
  /** How many of the launch checks failed (shared/preflight.ts); none before they have run. */
  preflightFailed?: number;
  /** Fake agent mode is on: every agent follows a script, and the window says so. */
  fake?: boolean;
  /** "Sleep when done" (shared/autoSleep.ts): whether it is armed, and when its countdown ends. */
  sleep?: SleepView;
  /** Away mode (shared/awayMode.ts). */
  away?: AwayView;
  /** The newer version and how far it is (null with the update setting off). */
  update?: UpdateView | null;
  /** The phone channel for Settings (shared/remote.ts); no token in it. */
  telegram?: TelegramView;
  setupNeeded: boolean;
  settings: SettingsView;
  accounts: AccountView[];
  /** The rounds of reading usage: the last, the next, and whether one runs now. */
  usageClock: UsageClock;
  repos: Repo[];
  workers: Worker[];
  tasks: Task[];
  /** Each Worker's open task as main sees it (shared/currentTask.ts), for the Workers that have one. */
  openTasks?: Record<string, string>;
  /** The merge queue, in order, with the PRs that left it (shared/mergeQueue.ts). */
  mergeQueue: MergeQueueEntry[];
  /** The merge policy's CI waivers in force (shared/mergePolicy.ts). */
  mergePolicy: CiWaiver[];
  decisions: Decision[];
  autoAnswers: AutoAnswer[];
  /** Pending only. */
  memorySuggestions: MemorySuggestion[];
  skillOffers: SkillOffer[];
  /** The last CHAT_SNAPSHOT (shared/paging) chat items; older ones come from `chat:page`. */
  chat: ChatItem[];
  /** Task outcomes not cleared from the inspector (results, and errors of a task), oldest first. */
  results: ChatItem[];
  /** The user's memos, shown in the right sidebar's Memos tab. */
  memos: Memo[];
  automations: Automation[];
  /** Loops (T-0686, shared/loops.ts), newest last: apart from `automations`, which has none of them. */
  loops?: LoopView[];
  /** Bots (shared/bots.ts), with their triggers among `automations`. */
  bots: Bot[];
  /** Characters of each bot's memory file, by bot id (T-0339). */
  botMemory?: Record<string, number>;
  /** Bots whose run waits for a usage limit or an account (T-0339); apart from `dispatcher`, which changes all the time. */
  botWait?: BotWait | null;
  /** Saved shell scripts, shown in the right sidebar's Scripts tab. */
  scripts: ShellScript[];
  /** Each repository's after-merge script as approved, by repository name (shared/afterMerge.ts). */
  afterMerge: Record<string, AfterMerge>;
  /** PRs of the app's own repository merged after the running build; null when not known (main/buildStatus.ts). */
  appBehind: number[] | null;
  /** Run commands started in this session of the app. */
  runs: RunView[];
  /** Task branches of this app being built or open as a preview (T-0497, shared/tryBranch.ts). */
  tries?: TryView[];
  /** This window is a preview of a task's branch (its task id), started by the app it came from (T-0497). */
  preview?: string | null;
  /** When the Dispatcher last edited a Today summary (T-0512): the view reads its summaries again. */
  todayEdited?: string | null;
  /** The IDE memory's sync with its remote repository. */
  memorySync: MemorySync;
  /** `window`, `modelWindow`: as a Worker's. */
  dispatcher: { busy: boolean; contextTokens: number; window?: number; modelWindow?: number | null; accountId: string | null; statusText: string; spend: Spend | null; busySince?: string | null };
}

/** `bytes`: the file's size in the worktree, for a big file shown folded (none when it was deleted). */
export interface DiffFile { path: string; added: number; removed: number; status: 'A' | 'M' | 'D' | 'R' | '?'; patch: string; bytes?: number }
export interface DiffView { base: string; branch: string; files: DiffFile[]; truncated: boolean; error?: string }

/** A note the user keeps in the app. A shared one is also given to the Dispatcher with its system prompt. */
/** A shell command or script the user keeps and runs with a click (shared/scripts.ts). */
export interface ShellScript {
  id: string;
  name: string;
  /** One or more lines, run as one "!" line is. */
  cmd: string;
  /** Where it runs: a repository's name, or '' for the IDE home. */
  repo: string;
  createdAt: string;
  updatedAt: string;
  lastRunAt: string | null;
  /** When its last run that went well started (T-0694). Unset: none since this was kept, or since its command changed. */
  lastOkAt?: string;
}

/** What rides with the next chat message as chips over its text (shared/preset.ts). */
export interface MessagePreset {
  /** Skills the user picked for the message's tasks (shared/skills.ts). */
  skills?: string[];
}

export type MentionKind = 'repo' | 'file' | 'pr' | 'task' | 'worker';

/** What "@" put over a composer's text as a chip (shared/mentions.ts). */
export interface Mention {
  kind: MentionKind;
  /** A repository's name, a file's path in its repository, a PR's URL, a task's or a Worker's id. */
  id: string;
  /** What the chip says: the name, the file's name, #number, the id. */
  label: string;
  /** A PR's or a task's title. */
  title?: string;
  /** The repository a file or a PR is in. */
  repo?: string;
  /** Anything else that helps the agent find it (a file's full path). */
  detail?: string;
}

export interface Memo {
  id: string;
  text: string;
  shared: boolean;
  createdAt: string;
  updatedAt: string;
}

/** How the last sync of IDE memory with its remote went. */
export interface MemorySync {
  /** A remote repository is set. */
  remote: boolean;
  state: 'off' | 'syncing' | 'ok' | 'error';
  /** When the last sync ended. */
  at: string | null;
  /** One line from git, when it failed. */
  error: string | null;
  /** Commits merged in from the remote and sent to it by the last sync. */
  pulled: number;
  pushed: number;
  /** Commits here that the remote still lacks. */
  pending: number;
}

export interface MemoryFile { path: string; title: string; kind: 'preference' | 'repo' | 'decision' | 'task' | 'other'; size: number;
  /** Characters, against `budget`: what a digest takes of the file at most (shared/memoryBudget.ts); null when no digest holds it. */
  chars: number; budget: number | null; updatedAt: string }
export interface MemoryHit {
  path: string; line: number; text: string; score: number;
  /** Its entry was withdrawn by a later line of the file (shared/memoryEdit.ts withdrawnLines); ranked last. */
  withdrawn?: boolean;
}
/** A page of memory search hits, best first, out of `total`. */
export interface MemoryHits { hits: MemoryHit[]; total: number }
