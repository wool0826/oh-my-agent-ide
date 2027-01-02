import path from 'node:path';
import { AgentSession, type SessionEvents } from './session';
import { connectorAllowedTools } from './connectors';
import { CodexSession } from './codexSession';
import { codexClient } from '../codex/client';
import { providerOf } from '../../shared/models';
import { alwaysAskHook, botToolHook, readOnlyHook, selfMergeHook, type SelfMerge } from './permissions';
import { sessionHosts } from '../../shared/ghHost';
import { selfMergeRefusal } from '../../shared/mergeQueue';
import { REMIND_AFTER, stepsReminder, stepsReminderHook } from './stepsReminder';
import { REVIEWER, reviewerAgent } from './selfReview';
import { accounts } from '../accounts';
import { store } from '../store';
import { userRulesSection } from '../claudeContext';
import { outputRoot, paths } from '../paths';
import { loadSettings } from '../settings';
import { limitEnv } from '../cpuLimit';
import { cachedModels, claudeHelperModel } from '../models';
import { modelLabel as labelFor } from '../../shared/models';
import { ensureWorktree, ghEnv } from '../repos';
import { t } from '../i18n';
import { ensureDir, nowIso, oneLine, run } from '../util';
import { log } from '../log';
import { artifactCommentLine } from '../../shared/artifactComment';
import { AT_WORK } from '../../shared/taskStatus';
import type { Notice, Provider, ShellRelayLog, Task, Worker } from '../../shared/types';
import type { MoveWhy } from './accountMove';
import { currentTask, openTask, spendTask } from '../../shared/currentTask';
import { isPaused } from '../../shared/pause';
import { FakeSession } from './fakeSession';
import { fakeMode } from '../fake';
import { hasSpend } from '../../shared/spend';
import { kTokens, modelWindow, workerWindow } from '../../shared/context';
import { WORKER_COMPACT } from '../../shared/compactInstructions';
import type { QueueMove } from '../../shared/queue';
import type { AmendInput } from '../../shared/amend';
import { needsPlan, taskStarted, workerGhHost, workerPrompt } from './workerPrompt';
import { SHELL_OUTPUT_CHARS, type TellKind, WORKER_ENV } from './workerText';
import { needsArtifacts, workerDisallowedTools } from '../../shared/workerTools';
import { gitBashFound } from './gitBash';
import { workerCodexTools, workerMemoryDir, workerTools, type BotTools, type StepsOp } from './workerTools';
import { readFilesIn } from './readFiles';
import { dryRun as botDryRun, propose as proposeBot } from '../botBuild';
import { requestMerge } from '../mergeRequest';
import { botWatch } from '../botWatch';
import { botServers } from '../botMcp';
import { serverBot, type AllowedTools } from '../../shared/botMcp';
import { suggestFromWorker } from './memorySuggest';
import * as archive from './workers/archive';
import * as spending from './workers/spend';
import * as carry from './workers/carry';
import * as cancel from './workers/cancel';
import * as amend from './workers/amend';
import * as localChain from './workers/localChain';
import * as messages from './workers/messages';
import * as notices from './workers/notices';
import * as permissions from './workers/permissions';
import * as pausing from './workers/pause';
import * as plans from './workers/plans';
import * as queue from './workers/queue';
import * as questions from './workers/questions';
import * as recover from './workers/recover';
import * as results from './workers/results';
import * as schedule from './workers/schedule';
import * as uiOverlap from './workers/uiOverlap';

// The Workers: their state, their sessions and the methods the rest of the app calls. What happens on each kind of
// event is in the area files under workers/ (permissions, questions, plans, results, queue, messages, cancel,
// archive); each takes this manager as its first argument and calls the public methods back through it.

/** A Worker's session: Claude Code, or Codex for a ChatGPT model. The owner uses what the two have in common. */
export type WorkerSession = AgentSession | CodexSession | FakeSession;
export class WorkerManager {
  // What the area files keep between calls, per Worker or per task. Only they and this class change it.
  sessions = new Map<string, WorkerSession>();
  /** What each Worker said last in its current turn: a permission card's purpose line comes from it (askWhy.ts). */
  said = new Map<string, string>();
  /**
   * Review fixes, CI fixes and follow-ups on finished tasks get different result-card wording. A review round keeps
   * the number of comments it was sent (0 for a merge conflict): its end is one line in the chat (T-0364).
   */
  reviewing = new Map<string, number>();
  /** Workers whose files were put back to a checkpoint since their last message. */
  restored = new Set<string>();
  /** The latest read of each Worker's changed files (recordChanged): an older read finishing later is dropped. */
  changedSeq = new Map<string, number>();
  ciFixing = new Set<string>();
  followups = new Set<string>();
  /** The last instructions to a Worker whose code task is over: what its follow-up task is made of if they bring commits (T-0426). */
  followUpAsk = new Map<string, { parentId: string; title: string | null; text: string }>();
  /** Follow-up tasks whose branch is read again at each tool call, as the commit that opened them may have switched it. */
  followUpBranch = new Set<string>();
  /** Plan-first tasks whose Worker was reminded to present its plan, until it presents one. */
  planNudged = new Set<string>();
  /** Tool calls per task made without progress steps, for the one-time reminder (see stepsReminder). */
  stepless = new Map<string, number>();
  /** Plan-first tasks whose Worker was already sent back once for leaving out the WHAT / HOW / OUTPUT lines. */
  summaryAsked = new Set<string>();
  /** Workers with no open task that the Dispatcher wrote to: what their turn says goes back to it. */
  replyOwed = new Set<string>();
  /** Workers whose turn the user started by writing to them: its end does not wake the Dispatcher (shared/directTurn.ts). */
  direct = new Set<string>();
  /** Workers sent a Dispatcher question that no turn of theirs has ended on yet. */
  questioned = new Set<string>();
  /** Requests that started a Dispatcher turn, per task (or Worker, with no task open). */
  requestWakes = new Map<string, number>();
  /** Workers whose session was ended from outside, to open again once the app is known to stay up (workers/recover.ts). */
  crashed = new Set<string>();
  /** What their dead process held for a compaction, to send to the new one. */
  crashHeld = new Map<string, string[]>();
  crashTimer: NodeJS.Timeout | null = null;
  /** Workers the user stopped whose turn has not ended yet: that turn's error is the Stop, not a failure. */
  stopping = new Map<string, 'user' | 'dispatcher'>();
  /** Tasks whose stall reminder went out, so a second stall flags the Worker instead of reminding it again. */
  stallNudged = new Set<string>();
  /** Tasks whose Worker was told once that a turn ended without RESULT; another such turn may finish them. */
  resultReminded = new Set<string>();
  /** Tasks that used the spare reminder of a turn a failed compaction cut short (shared/turnOutcome.ts reminderFor). */
  compactReminded = new Set<string>();
  /** Tasks finished without a PR whose branch GitHub was already asked about (queue.ts followUp). */
  branchChecked = new Set<string>();
  /** Tasks cancelled while this Worker's session had them, per Worker; it hears it with its next message. */
  notes = new Map<string, string[]>();
  /** "!" results passed on to a Worker with no task open, per Worker: they go with its next message (T-0320). */
  shellNotes = new Map<string, string[]>();
  /** Archived Workers whose worktree is being made again; a second call waits for the same one. */
  unarchiving = new Map<string, Promise<void>>();
  /** Messages that came while a usage limit held every account, per Worker; sent when the first limit resets. */
  held = new Map<string, string[]>();
  /** Tasks that waited unassigned and are being given a Worker now (its worktree is made): each holds a slot meanwhile. */
  binding = new Set<string>();

  list() { return store.data.workers; }

  /** The Worker did something: its idle clock starts again. */
  touch(w: Worker) {
    w.lastActiveAt = nowIso();
    store.changed();
  }

  /**
   * Background work its session still runs for its open task: subagents, and shells such as a test run or a build.
   * Each starts a turn by itself when it ends, so the Worker is still at work, not idle.
   */
  private pending(w: Worker) {
    const s = this.sessions.get(w.id);
    if (!s || this.currentTask(w)?.status !== 'running') return { agents: 0, shells: 0 };
    return { agents: s.background, shells: s.shells };
  }

  /** What a Worker waiting on background work shows, or null when it waits on none. */
  private pendingText(w: Worker, p = this.pending(w)) {
    if (p.agents > 0) return t('st.subagents', { n: p.agents });
    if (p.shells > 0) return t('st.shells', { n: p.shells });
    return null;
  }

  /** Its open task (shared/currentTask.ts, the rule the window draws it with), or null. */
  currentTask(w: Worker): Task | null {
    return openTask(w, (id) => store.task(id));
  }

  /**
   * The read-only rule of the task the Worker is on (T-0345), or of its latest when none is open: a turn between tasks
   * (a question, a note) stays read-only after a report-only task.
   */
  readOnlyOf(w: Worker): { readOnly: boolean; botRead: AllowedTools | null } {
    const task = currentTask(w, (id) => store.task(id));
    return { readOnly: !!task?.readOnly, botRead: task?.readOnly ? botWatch.allowedTools(serverBot(task), true) : null };
  }

  /** Why the Worker may not merge its own PR itself (T-0537): its task goes through request_merge and the merge queue. */
  selfMergeOf(w: Worker): SelfMerge | null {
    const task = this.currentTask(w);
    const repo = task?.repo ? store.repo(task.repo) ?? null : null;
    const why = selfMergeRefusal(task, repo);
    if (!why || !task?.branch) return null;
    const branch = task.branch;
    const prUrl = async () => {
      if (task.prUrl) return task.prUrl;
      const r = await run('gh', ['pr', 'view', branch, '--json', 'url', '-q', '.url'], { cwd: w.cwd, env: ghEnv(repo), timeoutMs: 30_000 }).catch(() => null);
      return r?.code === 0 ? r.stdout.trim() || null : null;
    };
    return { why, branch, prUrl, host: sessionHosts(workerGhHost(w)).named };
  }

  /** The bot builder's tools (main/botBuild.ts), working only while the Worker's task is a builder's. */
  private botTools(w: Worker): BotTools {
    return { dryRun: (a) => botDryRun(w, this.currentTask(w), a), propose: (a) => proposeBot(w, this.currentTask(w), a) };
  }

  /** A suggest_memory call: for the task being worked on, never a queued follow-up after it. */
  suggest(w: Worker, text: string, reason: string) {
    const x = w.taskIds.map((id) => store.task(id)).find((t) => !!t && AT_WORK.has(t.status)) ?? null;
    return suggestFromWorker(x, w.id, text, reason);
  }

  async create(opts: { title: string; repo: string | null; model: string }): Promise<Worker> {
    const id = store.nextWorkerId();
    let cwd: string;
    const repo = opts.repo ? store.repo(opts.repo) : null;
    if (opts.repo && !repo) throw new Error(t('err.noRepo', { name: opts.repo }));
    if (repo) cwd = await ensureWorktree(repo, id);
    else {
      cwd = path.join(paths().workspaces, id);
      ensureDir(cwd);
    }
    const w: Worker = {
      id, title: opts.title, model: opts.model, accountId: null, sessionId: null, cwd,
      repo: repo?.name ?? null, status: 'idle', statusText: '', contextTokens: 0, taskIds: [],
      createdAt: nowIso(), lastActiveAt: nowIso(), knowledge: '',
    };
    store.data.workers.push(w);
    store.changed();
    store.handout(t('ev.workerCreated', { id: w.id, repo: repo ? repo.name : t('general'), model: modelLabel(w.model) }));
    return w;
  }

  /**
   * Open a session on a picked account if none is open. Null when no account can carry it: a usage limit holds every
   * one, or every one is switched off (then only a task already under way goes on, on the session it has).
   */
  ensureSession(w: Worker): WorkerSession | null {
    const existing = this.sessions.get(w.id);
    const task = this.currentTask(w);
    if (existing && !existing.closed) return existing.ready(!!task && taskStarted(w, task)) ? existing : null;
    // The Worker's model decides whose agent runs it, and so which accounts can carry it.
    const provider = providerOf(w.model, cachedModels().models);
    // The account the task is pinned to (T-0334), read again whenever the session takes work.
    const pin = () => this.currentTask(w)?.account ?? null;
    // The MCP servers of the task's bot (T-0344), read the same way; not a builder's task's, and not on Codex, which has
    // no approval path for them. The bot's tool switches are checked on every call (botToolHook, permissionHandler).
    const servers = () => botServers(botWatch.sessionServers(serverBot(this.currentTask(w))));
    // Fake agent mode: a scripted session with the Worker's real permission, question and plan handler. No account,
    // unless the test registered some: then it is placed and moved the way a real session is.
    if (fakeMode()) {
      const acc = accounts.list().length ? this.openOn(w, provider, w.model, pin()) : null;
      if (accounts.list().length && !acc) return null;
      const fake = new FakeSession({ label: w.id, model: w.model, cwd: w.cwd, accountId: acc?.id ?? null, pin, resume: w.sessionId, steps: (op) => this.steps(w, op), carry: () => carry.carryBack(this, w, 'compact'), bot: this.botTools(w), servers, canUseTool: permissions.permissionHandler(this, w), permissionMode: needsPlan(this.currentTask(w)) ? 'plan' : 'auto' }, this.sessionEvents(w));
      this.sessions.set(w.id, fake);
      return fake;
    }
    // A model held by its own weekly limit on every account runs as another one (T-0310); the session does the same.
    const model = accounts.modelFor(w.model);
    const acc = this.openOn(w, provider, model, pin());
    if (!acc) return null;
    const memDir = workerMemoryDir(w);
    // A repository Worker saves a task's files outside its worktree (decision 321): that folder is its to write too.
    const out = outputRoot(w.id);
    ensureDir(out);
    const outside = path.resolve(out) === path.resolve(w.cwd) ? [] : [out];
    const readFiles = readFilesIn([w.cwd, ...outside]);
    const events = this.sessionEvents(w);
    const ghHost = workerGhHost(w);
    // Codex has no tool hooks: the steps reminder is added to the turn in progress instead (Claude: stepsReminderHook).
    const codexEvents: SessionEvents = {
      ...events,
      onTool: (name, summary) => {
        events.onTool?.(name, summary);
        const task = this.currentTask(w);
        const text = stepsReminder(this.stepless, task, name);
        const cs = this.sessions.get(w.id);
        // Not delivered: the next tool call tries again.
        if (text && task && cs instanceof CodexSession) void cs.steer(text).then((ok) => { if (!ok) this.stepless.set(task.id, REMIND_AFTER - 1); });
      },
    };
    const s: WorkerSession = provider === 'chatgpt' ? new CodexSession({
      label: w.id,
      model: w.model,
      cwd: w.cwd,
      instructions: workerPrompt(w, true) + (loadSettings().claudeRules ? userRulesSection() : ''),
      accountId: acc.id,
      resume: w.sessionId,
      spent: w.sessionSpend,
      effort: loadSettings().workerEffort,
      tools: workerCodexTools(loadSettings().claudeMemory ? memDir : null, (kind, text) => this.fromWorker(w, kind, text), (op) => this.steps(w, op), () => this.currentTask(w), (text, reason) => this.suggest(w, text, reason), this.botTools(w), () => requestMerge(w, this.currentTask(w)), readFiles),
      // Files in the worktree are the Worker's to change; anything past it (the network for a push, other folders) is asked.
      sandbox: 'workspace-write',
      writableRoots: outside,
      // Every Codex session runs in one process, so a host of its own goes to its commands. gh reads '' as not set.
      get shellEnv() { return { ...limitEnv(w.cwd), GH_HOST: ghHost ?? '' }; },
      approvalPolicy: 'on-request',
      approve: permissions.codexApproval(this, w),
    }, codexEvents, codexClient()) : new AgentSession({
      label: w.id,
      model: w.model,
      cwd: w.cwd,
      additionalDirectories: outside,
      systemAppend: workerPrompt(w) + (loadSettings().claudeRules ? userRulesSection() : ''),
      // One auto-memory per repository, shared with the user's own Claude Code sessions there (not one per worktree).
      // Off in Settings: no Claude Code auto-memory at all, rather than a separate one per worktree.
      settings: { ...(loadSettings().claudeMemory ? { autoMemoryDirectory: memDir } : { autoMemoryEnabled: false }), bashOutputMaxChars: SHELL_OUTPUT_CHARS },
      mcpServers: { oma: workerTools(loadSettings().claudeMemory ? memDir : null, (kind, text) => this.fromWorker(w, kind, text), (op) => this.steps(w, op), () => this.currentTask(w), (text, reason) => this.suggest(w, text, reason), this.botTools(w), () => requestMerge(w, this.currentTask(w)), readFiles) },
      disallowedTools: workerDisallowedTools(process.platform, gitBashFound()),
      // Read as each process starts: the setting may have changed since.
      get env() { return { ...WORKER_ENV, ...limitEnv(w.cwd), GH_HOST: ghHost }; },
      limited: true,
      connectors: loadSettings().claudeConnectors,
      // The Artifact tools only for a task that asks for them; a question between tasks goes by the latest one (T-0531).
      artifacts: () => { const task = currentTask(w, (id) => store.task(id)); return task ? needsArtifacts(task) : null; },
      allowedTools: connectorAllowedTools(loadSettings().claudeConnectors, loadSettings().artifactAutoReply),
      // Never between turns: a Worker is compacted before its next task (startTask, WORKER_TASK_COMPACT). In the middle
      // of one only Claude Code compacts it, by itself past the size picked in Settings (the window less its reserve).
      compactAt: () => Infinity,
      contextWindow: () => workerWindow(loadSettings().workerCompactAt, provider),
      compactInstructions: WORKER_COMPACT,
      accountId: acc.id,
      pin,
      servers,
      resume: w.sessionId,
      spent: w.sessionSpend,
      settingSources: w.repo ? ['project', 'local'] : [],
      effort: loadSettings().workerEffort,
      permissionMode: needsPlan(this.currentTask(w)) ? 'plan' : 'auto',
      canUseTool: permissions.permissionHandler(this, w),
      hooks: { PreToolUse: [readOnlyHook(() => this.readOnlyOf(w)), selfMergeHook(() => this.selfMergeOf(w)), botToolHook(() => botWatch.allowedTools(serverBot(this.currentTask(w)))), alwaysAskHook(() => (store.data.away?.on ? { cwd: w.cwd } : null))], PostToolUse: [stepsReminderHook((tool) => stepsReminder(this.stepless, this.currentTask(w), tool))], ...carry.carryHooks(this, w) },
      // Registered even with self-review off, so turning it on reaches sessions that are already open.
      // Its model is read when the session starts, like the Worker's own.
      agents: { [REVIEWER]: reviewerAgent(claudeHelperModel()) },
    }, events);
    this.sessions.set(w.id, s);
    return s;
  }

  /**
   * The account a new session opens on: the one its task is pinned to while that is free; else the Worker's own while
   * free, else the freest. Opened elsewhere than the Worker was, it has moved, and its log says so. Null: none can.
   */
  private openOn(w: Worker, provider: Provider, model: string, pin: string | null) {
    const own = accounts.get(w.accountId);
    const acc = pin
      ? (accounts.isFree(pin, model) ? accounts.get(pin) : null)
      : own && own.provider === provider && accounts.isFree(own.id, model) ? own : accounts.pick(undefined, provider, model);
    if (acc && own && own.id !== acc.id && own.provider === acc.provider) this.moved(w, own.id, acc.id, pin ? 'pin' : accounts.isPausedId(own.id) ? 'off' : 'limit');
    return acc;
  }

  /** A Worker's session moved to another account: a line in its log says from where, to where and why. */
  private moved(w: Worker, from: string | null, to: string, why: MoveWhy) {
    store.log(w.id, 'event', t('log.accountMoved', { from: accounts.labelOf(from), to: accounts.labelOf(to), why: t(`log.moveWhy.${why}`) }));
  }

  /**
   * An account was switched off (T-0334): each Worker at work on it moves to another account and goes on, the way a
   * usage limit moves it (the session's relocate); a task pinned to it, a Codex thread, or no free account: it waits
   * until it can go on. Workers between turns move with their next message.
   */
  accountOff(id: string) {
    for (const [wid, s] of this.sessions) {
      if (s.closed || s.accountId !== id || !s.busy) continue;
      log.info(`[${wid}] its account was switched off`);
      s.relocate();
    }
  }

  /** What a Worker's session reports, whichever agent runs it. */
  private sessionEvents(w: Worker): SessionEvents {
    return {
      onInit: (sid) => { w.sessionId = sid; store.changed(); },
      onAccount: (id) => { w.accountId = id; store.changed(); },
      onMove: (from, to, why) => this.moved(w, from, to, why),
      onText: (text) => {
        store.log(w.id, 'worker', text);
        if (text.trim()) this.said.set(w.id, text);
        w.statusText = oneLine(text, 140);
        this.touch(w);
      },
      onTool: (name, summary) => {
        w.statusText = summary;
        messages.toolSeen(this, w, name, summary);
        store.changed();
      },
      onArtifactComment: (e) => store.log(w.id, 'event', artifactCommentLine(t, e)),
      onPrComments: (use, output, at) => messages.notePrComments(this, w, use, output, at),
      onPublished: (p) => messages.notePublished(this, w, p),
      onContext: (n) => { w.contextTokens = n; },
      onWindow: (n) => { w.window = n; store.changed(); },
      onModelWindow: (real, asked) => { w.modelWindow = modelWindow(w.modelWindow, real, asked); store.changed(); },
      onSpend: (turn, session) => {
        w.sessionSpend = session;
        // A turn outside any open task (a message to an idle Worker) counts toward its latest started task.
        const task = spendTask(w, (id) => store.task(id));
        if (hasSpend(turn)) spending.chargeTurn(this, w, task, turn);
        store.changed();
      },
      onStatus: (st, text, held = []) => {
        // The turn the user stopped, or a pause cut (T-0494), ends in an error: the Worker is idle, not in error.
        const stopped = st !== 'busy' && (this.stopping.has(w.id) || isPaused(this.currentTask(w)));
        // A turn starts or ends: what the Worker said before belongs to another turn.
        this.said.delete(w.id);
        // A compaction ends before the session goes idle; one cut short by an error or a closed session ends here.
        if (st !== 'busy') w.compactingSince = null;
        if (st === 'busy') {
          if (w.status !== 'waiting') w.status = 'running';
          w.stalledAt = null;
        } else if (st === 'idle' && !stopped && this.pendingText(w)) {
          // The turn ended to wait for background subagents or shells (a long test run or build), and each one starts
          // a turn by itself when it ends: the Worker is still at work on its task, not idle (T-0046, T-0064).
          w.status = 'running';
          w.statusText = this.pendingText(w)!;
        } else if (st === 'idle' || stopped) {
          w.status = 'idle';
          if (stopped) {
            w.statusText = '';
            // A session that died after the stop never ended its turn: its task is stopped all the same.
            const task = this.currentTask(w);
            if (st !== 'idle' && task && task.status !== 'queued' && !isPaused(task)) results.fail(this, w, task, text);
            this.stopping.delete(w.id);
          }
        } else if (st === 'error' && recover.sessionEnded(this, w, text, held)) {
          // Ended from outside (the app or the computer going down, a kill): no failure of its task (T-0496).
        } else {
          if (held.length) log.warn(`[${w.id}] session error; ${held.length} held message(s) not sent`);
          w.status = 'error';
          w.statusText = text;
          store.log(w.id, 'event', t('log.error', { msg: text }));
          // A failed turn has settled its task already (onTurnEnd). A task still in progress here lost its session
          // (the process died or never launched), so it failed too: a Worker in error has nothing in progress.
          // A queued task never ran on this session; it stays for when the limit resets.
          const task = this.currentTask(w);
          if (task && task.status !== 'queued') results.fail(this, w, task, text);
        }
        this.touch(w);
        if (st === 'idle') this.fillSlots();
      },
      onTurnEnd: (r) => {
        void results.recordChanged(this, w);
        // The session works again: a later end from outside is the first in a row (shared/crashRecovery.ts).
        if (!r.isError && !r.internal) { const x = this.currentTask(w); if (x?.crashes) x.crashes = 0; }
        // With more input queued, the turn that follows settles the task.
        if (r.internal || r.queued) return;
        results.turnEnded(this, w, r.text, r.isError, !!r.background, !!r.compactFailed);
      },
      // Between turns: the background work it waited on changed, before a turn of its own started.
      onBackground: () => {
        if (this.sessions.get(w.id)?.busy || w.status !== 'running') return;
        const text = this.pendingText(w);
        // Shells coming and going are not activity: they must not restart the wait before the stall reminder.
        if (text) { w.statusText = text; return store.changed(); }
        // The last one settled on its running task: Claude Code starts a turn by itself to hear it, and that turn may
        // think for minutes before it says anything. Still at work until it ends (T-0348); if no turn comes, the
        // stall watchdog (shared/stall.ts) catches it as it would an idle Worker.
        if (this.currentTask(w)?.status === 'running') {
          w.statusText = '';
          return this.touch(w);
        }
        w.status = 'idle';
        w.statusText = '';
        this.touch(w);
      },
      // A task message that waited for a compaction goes out when the limit resets.
      onLimited: (held) => {
        if (held?.length) this.held.set(w.id, [...(this.held.get(w.id) ?? []), ...held]);
        // A paused task stays paused; the limit is waited for when it is resumed.
        if (isPaused(this.currentTask(w))) return;
        queue.pause(this, w, this.currentTask(w));
      },
      // Messages sent while a stopped turn was ending: its task is stopped now, so they go out as new messages do
      // (a follow-up reopens it, or waits for a slot).
      onResend: (texts) => texts.forEach((m) => messages.post(this, w, m)),
      // Shown in the Worker's conversation. A failed compaction leaves the task alone (it is retried later).
      onCompact: (e) => {
        w.compactingSince = e.phase === 'start' ? nowIso() : null;
        // The task's record is written before the summary, whoever compacts (Codex has no hook for it). Not before a
        // new task: the task it would record has not reached the conversation yet.
        if (e.phase === 'start' && !this.sessions.get(w.id)?.compactingForTask) carry.saveCarry(this, w);
        if (e.phase === 'start') {
          w.statusText = t('st.compacting');
          store.log(w.id, 'event', t('log.compacting', { a: kTokens(e.tokens) }));
        } else {
          if (w.statusText === t('st.compacting')) w.statusText = '';
          store.log(w.id, 'event', e.phase === 'done' ? t('log.compacted', { a: kTokens(e.from), b: kTokens(e.to) }) : t('log.compactFailed', { msg: oneLine(e.error, 200) }));
        }
        store.changed();
      },
    };
  }

  /**
   * The user's (or the Dispatcher's) Stop. A turn under way is interrupted, with what was sent after it, and its
   * task shows as stopped, not failed. With no turn under way, an open task (one that waits for the Dispatcher) is
   * stopped at once and gives its slot back. Says which it was.
   */
  async stop(workerId: string, by: 'user' | 'dispatcher'): Promise<'interrupted' | 'stopped' | 'idle'> {
    const s = this.sessions.get(workerId);
    if (s?.busy) {
      this.stopping.set(workerId, by);
      await s.interrupt();
      return 'interrupted';
    }
    const w = store.worker(workerId);
    const task = w ? this.currentTask(w) : null;
    if (!w || !task || !AT_WORK.has(task.status)) return 'idle';
    // Its turn ended to wait for background subagents or shells: they go with their process, or one would start a turn
    // on the stopped task when it ends. The next message resumes the same conversation in a new process.
    if (s && s.background + s.shells > 0) {
      if ('stopCommands' in s) s.stopCommands();
      s.close();
      this.sessions.delete(w.id);
      this.said.delete(w.id);
      w.compactingSince = null;
    }
    // Idle first: failing the task frees the slot, and fillSlots may hand this Worker held feedback or queued work.
    w.status = 'idle';
    w.statusText = '';
    this.stopping.set(w.id, by);
    results.fail(this, w, task, '');
    this.stopping.delete(w.id);
    this.touch(w);
    return 'stopped';
  }

  closeAll() {
    for (const s of this.sessions.values()) s.close();
    this.sessions.clear();
  }

  // The rest of the app calls these; the work is done in the area files.
  revokeGrant(taskId: string, key: string) { return permissions.revokeGrant(this, taskId, key); }
  fromWorker(w: Worker, kind: TellKind, text: string, spoken?: boolean): string { return questions.fromWorker(this, w, kind, text, spoken); }
  ask(workerId: string, text: string) { return questions.askWorker(this, workerId, text); }
  steps(w: Worker, op: StepsOp): string { return plans.steps(this, w, op); }
  checkpoints(workerId: string) { return results.checkpoints(this, workerId); }
  restore(workerId: string, ref: string) { return results.restore(this, workerId, ref); }
  diff(workerId: string) { return results.diff(this, workerId); }
  assign(task: Task, workerId: string | null, model: string): Promise<Worker> { return queue.assign(this, task, workerId, model); }
  enqueue(task: Task, how: 'blocked' | 'slot' | 'limit' | 'held' | 'near') { return queue.enqueue(this, task, how); }
  startHeld(ids: string[] | 'all', by: 'user' | 'dispatcher') { return queue.startHeld(this, ids, by); }
  scheduleTask(id: string, at: string | null) { return schedule.scheduleTask(this, id, at); }
  armSchedule() { schedule.armSchedule(this); }
  unassigned(task: Task, msg: string) { return queue.unassigned(this, task, msg); }
  slotFree(task?: Task) { return queue.slotFree(this, task); }
  accountFree(model: string, account?: string | null) { return queue.accountFree(model, account); }
  onPrSettled(doneTask: Task, merged: boolean) { return queue.onPrSettled(this, doneTask, merged); }
  /** A task ended, or its local-only branch was merged or has nothing to merge: what waits on it goes on (T-0601). */
  followUp(dep: Task) { return queue.followUp(this, dep); }
  recheckLocalWaits() { return localChain.recheckLocalWaits(this); }
  startUnmerged(id: string) { return localChain.startUnmerged(this, id); }
  uiMerged(tasks: readonly Task[]) { return uiOverlap.uiMerged(this, tasks); }
  sweepWaiting(now?: number) { return queue.sweepWaiting(this, now); }
  /** Tasks held near the usage limit start when their hold is over (T-0579). */
  sweepNear(now?: number) { return queue.sweepNear(this, now); }
  startNow(id: string, by?: 'user' | 'dispatcher') { return queue.startNow(this, id, by); }
  usageHoldFor(task: Task, model: string) { return queue.usageHoldFor(task, model); }
  sweepStalled(now?: number) { return queue.sweepStalled(this, now); }
  compactIdle(now?: number) { return queue.compactIdle(this, now); }
  fillSlots() { return queue.fillSlots(this); }
  retryQueued() { return queue.retryQueued(this); }
  resumeAfterRestart() {
    queue.resumeAfterRestart(this);
    // Scheduled starts (T-0484) are kept in the state: the ones due while the app was closed are released now.
    schedule.armSchedule(this);
  }
  recoverCrashed() { return recover.recoverCrashed(this); }
  effortFor(task: Task | null) { return queue.effortFor(this, task); }
  send(workerId: string, from: 'user' | 'dispatcher', text: string, forward = false, title: string | null = null) { return messages.send(this, workerId, from, text, forward, title); }
  commandsInWay(workerId: string) { return messages.commandsInWay(this, workerId); }
  sendReview(task: Task, body: string, kind?: Notice['kind'], n?: number, conflict?: boolean) { return notices.sendReview(this, task, body, kind, n, conflict); }
  relayShell(workerId: string, text: string, shell: ShellRelayLog) { return messages.relayShell(this, workerId, text, shell); }
  cancelTask(id: string, by: 'user' | 'dispatcher') { return cancel.cancelTask(this, id, by); }
  pauseTask(id: string, by: 'user' | 'dispatcher') { return pausing.pauseTask(this, id, by); }
  resumeTask(id: string, by: 'user' | 'dispatcher') { return pausing.resumeTask(this, id, by); }
  stopPaused(id: string, by: 'user' | 'dispatcher') { return pausing.stopPaused(this, id, by); }
  clearQueue(by: 'user' | 'dispatcher') { return cancel.clearQueue(this, by); }
  amendTask(id: string, a: AmendInput, by: 'user' | 'dispatcher') { return amend.amendTask(this, id, a, by); }
  moveInQueue(id: string, move: QueueMove) {
    const moved = queue.moveInQueue(id, move);
    // A task made urgent is no longer held near the usage limit.
    if (moved) queue.sweepNear(this);
    return moved;
  }
  inUse(workerId: string) { return archive.inUse(this, workerId); }
  archive(workerId: string): Promise<{ kept: 'task' | 'dirty' | null }> { return archive.archive(this, workerId); }
  checkArchive(workerId: string) { return archive.checkArchive(this, workerId); }
  checkRetire(name: string) { return archive.checkRetire(this, name); }
  retireRepo(name: string): Promise<string[]> { return archive.retireRepo(this, name); }
  unarchive(w: Worker): Promise<void> { return archive.unarchive(this, w); }
  autoArchive() { return archive.autoArchive(this); }
}

export function modelLabel(m: string) {
  return labelFor(m, cachedModels().models);
}

export const workers = new WorkerManager();
