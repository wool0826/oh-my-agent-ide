/* eslint-disable @typescript-eslint/no-explicit-any -- SDK message fields the SDK types leave out (usage, is_error, terminal_reason, queued_turn_count) and untyped tool input. */
import { query, type CanUseTool, type McpServerConfig, type Options, type PermissionMode, type Query, type SDKMessage, type SDKStatusMessage, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { BOT_DRY_RUN_TOOL } from '../../shared/botBuild';
import { accounts, ollamaFaultText } from '../accounts';
import { cachedModels } from '../models';
import { providerOf } from '../../shared/models';
import { compactWindow, ctxOf, sessionMode, sessionModeAnswer, turnFault, withoutAutoMode } from '../../shared/ollama';
import { accountStep, type MoveWhy } from './accountMove';
import { familyInLimitText } from '../../shared/modelLimit';
import { claudeExecutable, pluginPath } from '../runtime';
import { log } from '../log';
import { PushQueue } from '../util';
import { SpendMeter, spendOf, turnTokensOf, type SessionSpend, type Spend } from '../../shared/spend';
import { COMPACT_AT, CONTEXT_WINDOW, shouldCompact } from '../../shared/context';
import { compactCommand } from '../../shared/compactInstructions';
import { artifactEnv, CONNECTOR_CHECK_MS, connectorChanges, connectorSettings, toReconnect } from './connectors';
import { t } from '../i18n';
import { parseArtifactComment, userMessageText, writesComment, type ArtifactComment } from '../../shared/artifactComment';
import { ghCommentUse, toolResultText, type GhCommentUse } from '../../shared/prComments';
import { publishUse, publishedUrl, type Published, type PublishUse } from '../../shared/published';
import { needsRestart } from '../../shared/botMcp';
import { scrubSecrets } from '../../shared/botWatch';
import { spawnTracked } from './spawnTracked';
import { runsCommand } from '../../shared/shellWords';
import { artifactSwitch } from '../../shared/workerTools';
import { MOVE_ANSWER_MS, moveIn, startedAt, waitsForShell, type CommandInWay } from '../../shared/longCommand';
import { withLimit } from '../../shared/timeLimit';

/** Compaction as the owner sees it: Claude Code's own (mid-turn) and the app's /compact alike. */
export type CompactEvent =
  | { phase: 'start'; tokens: number }
  | { phase: 'done'; from: number; to: number }
  /** limited: a usage limit stopped it. The account is held, and the compaction is retried on another account if one is free. */
  | { phase: 'failed'; error: string; limited: boolean };

export interface SessionConfig {
  label: string;
  model: string;
  cwd: string;
  systemAppend: string;
  accountId: string | null;
  resume: string | null;
  mcpServers?: Record<string, McpServerConfig>;
  canUseTool?: CanUseTool;
  disallowedTools?: string[];
  /** Tools used without asking, over the permission mode (connectorAllowedTools). */
  allowedTools?: string[];
  /** Workers load project settings so the repo's CLAUDE.md applies. */
  settingSources?: Options['settingSources'];
  effort?: Options['effort'];
  additionalDirectories?: string[];
  hooks?: Options['hooks'];
  tools?: Options['tools'];
  /** Default auto. plan = read-only until ExitPlanMode is approved. */
  permissionMode?: PermissionMode;
  /** Flag settings for this session (e.g. where Claude Code keeps its auto-memory). */
  settings?: Options['settings'];
  /** Subagents the session can start with the Agent tool (e.g. the self-review reviewer). */
  agents?: Options['agents'];
  /** Spend already counted for the resumed session (from onSpend), so the resumed totals are not counted twice. */
  spent?: SessionSpend | null;
  /** Context size from which the idle session is compacted after a turn, read when the turn ends (Infinity: never). Default COMPACT_AT. */
  compactAt?: () => number;
  /** What the app's /compact asks the summary to keep (see shared/compactInstructions). */
  compactInstructions?: string;
  /**
   * The window Claude Code compacts by itself in (autoCompactWindow). Default CONTEXT_WINDOW; a Worker's and the
   * Dispatcher's go by the settings (workerWindow, dispatcherWindow). A process keeps the one it started with, so it is read when one starts and when a message
   * goes out: a change ends the process between turns, and the message resumes the conversation in the new window.
   */
  contextWindow?: () => number;
  /** Extra environment for this session's Claude Code process, over the account's. */
  env?: NodeJS.ProcessEnv;
  /** It and all it starts keep to the processors of the setting (T-0961): a Worker's. */
  limited?: boolean;
  /**
   * claude.ai connectors and the Artifact tool (connectors.ts): true keeps them on and reconnects connectors that
   * failed; false keeps them out. Unset leaves Claude Code's defaults.
   */
  connectors?: boolean;
  /**
   * With the connectors on, whether the current task wants the Artifact tools (T-0531, shared/workerTools.ts); null:
   * no task to say, keep what the process has. Unset: always on. Read when a process starts and when a message goes
   * out: a change ends the process between turns (artifactSwitch), and the next message resumes it with the other set.
   */
  artifacts?: () => boolean | null;
  /** The account the session's current task is pinned to (T-0334), read when it takes work or hits a limit: it never moves off it. */
  pin?: () => string | null;
  /**
   * The MCP servers of the current task's bot (T-0344), read when the process starts and when the session takes work:
   * a different `key` ends the process between turns, and the next message resumes the session with them. `secrets`:
   * values its logs hide.
   */
  servers?: () => BotServers | null;
}

/** A bot's servers as a session starts them (main/botMcp.ts sessionServers). */
export interface BotServers { config: Record<string, McpServerConfig>; key: string; secrets: string[] }

export interface SessionEvents {
  onInit?(sessionId: string): void;
  onText?(text: string): void;
  onTool?(name: string, summary: string): void;
  /**
   * queued: more input is waiting, so another turn follows and settles what this one left open.
   * background: subagents, workflows or background shells the session started are still running; each one starts a turn
   * by itself when it settles.
   */
  onTurnEnd?(r: { text: string; isError: boolean; internal: boolean; queued?: boolean; background?: boolean; compactFailed?: boolean }): void;
  /** What a turn cost (hidden turns and turns a usage limit cut off included; zero when it only set the baseline), before onTurnEnd. Keep `session` for `spent`. */
  onSpend?(turn: Spend, session: SessionSpend): void;
  onContext?(tokens: number): void;
  /** A process starts with this window asked for, and keeps it. */
  onWindow?(asked: number): void;
  /** The window Claude Code says it runs in: the one asked for, or the Claude model's own when smaller; once per process and model. */
  onModelWindow?(real: number, asked: number): void;
  onAccount?(accountId: string | null): void;
  /** The session moved to another account (T-0334): it resumes there. */
  onMove?(from: string | null, to: string, why: MoveWhy): void;
  /** `held`: with an error, what waited for a compaction the dead process took with it, still to send (T-0496). */
  onStatus?(status: 'busy' | 'idle' | 'error', text: string, held?: string[]): void;
  /** The number of background subagents/workflows (n) or shells/monitors (shells) still running changed (between turns too). */
  onBackground?(n: number, shells: number): void;
  /** Every account is held by a limit. `held`: messages that waited for a compaction and were not sent. */
  onLimited?(held?: string[]): void;
  /** Sent after Stop, while the stopped turn was ending: the input queue was dropped, so the owner sends them again. */
  onResend?(texts: string[]): void;
  /** Compaction started or ended. A failed one never fails the turn: the conversation stays as it was. */
  onCompact?(e: CompactEvent): void;
  /**
   * A turn Claude Code started for a comment sent to Claude on an artifact (shared/artifactComment.ts): `start` when
   * the comment comes in, `end` when the turn ends, with whether a reply was posted in it.
   */
  onArtifactComment?(e: { phase: 'start' | 'end'; comment: ArtifactComment; replied: boolean }): void;
  /** A shell call that read or posted PR comments with gh went through; `output` is what it printed, `at` when it was made (shared/prComments.ts). */
  onPrComments?(use: GhCommentUse, output: string, at: string): void;
  /** The Worker's own Artifact call put a local HTML file up at an address (shared/published.ts). */
  onPublished?(p: Published): void;
}

function userMsg(text: string): SDKUserMessage {
  return { type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null };
}

/**
 * Error text that says a usage limit stopped the request. Matched only against what Claude Code reports as the error
 * (a result's error text, a failed compaction, the process's own error), never the assistant's words: its work may
 * well mention issue #429 or a rate limiter.
 */
export const LIMIT_RE = /rate.?limit|usage limit|limit reached|\b429\b|5-hour|weekly limit|out of extra usage/i;

/** Turn ends Claude Code reports for a turn that was interrupted. */
const ABORTED = new Set(['aborted_streaming', 'aborted_tools']);

/** A Worker's report line (workerPrompt.ts parseResult): what no compaction writes. */
const REPORT_RE = /^\s*(?:RESULT|BLOCKED):/im;
/** The model Claude Code names on the messages it writes itself (a failed /compact's text, a limit notice). */
const SYNTHETIC = '<synthetic>';
const assistantText = (content: unknown) => (content as any[]).map((b) => (b?.type === 'text' ? b.text : '')).join(' ');

/** The session's flag settings plus the app's context window, so Claude Code compacts by itself before reaching it. */
/** A settings file path (a string) is passed as is: neither the context window nor the connector switch is added. */
export function sessionSettings(settings: Options['settings'], connectors?: boolean, window = CONTEXT_WINDOW, artifact?: boolean): Options['settings'] {
  if (typeof settings === 'string') return settings;
  return { ...(connectors === undefined ? {} : connectorSettings(connectors, artifact ?? connectors)), ...settings, autoCompactWindow: window };
}

/**
 * One Claude Code session. Input comes through a queue so the conversation stays open;
 * when the account hits its limit, the same session is resumed with another account's token.
 */
export class AgentSession {
  cfg: SessionConfig;
  ev: SessionEvents;
  sessionId: string | null;
  contextTokens = 0;
  busy = false;
  closed = false;
  /** Background subagents and workflows still running in this session's process. */
  background = 0;
  /**
   * Background shells, monitors and MCP tasks still running in it (a test run or a build started in the background).
   * Each one wakes the session when it ends, like a subagent, but one may also run on indefinitely (a dev server).
   */
  shells = 0;
  private q: Query | null = null;
  private input: PushQueue<SDKUserMessage> | null = null;
  private pendingInternal = 0;
  private internalTurn = false;
  /**
   * The model itself answered in this turn. A /compact's turn never has its words (a failed one has only Claude Code's
   * own `<synthetic>` text), so such a turn is not the compaction's, even while one waits (T-0392).
   */
  private modelSpoke = false;
  private turnText: string[] = [];
  /** This turn's assistant said a usage limit rejected it (the SDK's own error, not its text). */
  private limitHit = false;
  /** The artifact comment the running turn answers, the reply calls it made, and whether one of them went through. */
  private comment: ArtifactComment | null = null;
  private commentCalls = new Set<string>();
  private commentReplied = false;
  /** Shell calls in flight that read or post PR comments with gh, until their result comes (onPrComments). */
  private ghCalls = new Map<string, { use: GhCommentUse; at: string }>();
  /** Artifact calls that put a page up, until their result says where. */
  private publishCalls = new Map<string, PublishUse>();
  /**
   * Shell commands the turn waits for (T-0604), by tool call, until their result comes. `taskId`: Claude Code's id for
   * a command that has started; `wanted`: a message waits for it to end.
   */
  private commands = new Map<string, { command: string; at: number; taskId: string | null; wanted: boolean; moving?: Promise<boolean> }>();
  /** Claude Code's ids of the background shells and monitors still running: interrupting a turn does not stop them. */
  private shellIds = new Set<string>();
  private inWay: Promise<CommandInWay[]> = Promise.resolve([]);
  /** interrupt() was called during this turn: its error is the Stop, and input queued after it is dropped with it. */
  private interrupted = false;
  /** Sent after interrupt(), before the stopped turn ended: kept when the queue is dropped. */
  private afterStop: string[] = [];
  private failingOver = false;
  /** Its account was switched off during this turn (relocate): the turn was interrupted to resume on another account. */
  private relocating = false;
  /** A compaction in progress, with the context size it started from. */
  private compacting: { from: number } | null = null;
  /**
   * The context at the first step after the last compaction (0 before any). A boundary reports less than the
   * next request really holds, so it is measured there.
   */
  private compactFloor = 0;
  private floorPending = false;
  /** Why a compaction failed during the current turn, until its result. */
  private compactFailure: string | null = null;
  /**
   * A compaction failed since the last turn the owner judged: in this turn, or in the /compact turn before it whose end
   * let the held task message go. That turn end may not be the task's (T-0541).
   */
  private compactFailedSince = false;
  /** Kept across restarts of the query (failover, a dead process): the resumed session continues its totals. */
  private meter: SpendMeter;
  /** The key of the bot servers the running process started with ('' for none), and the values its logs hide. */
  private serversKey = '';
  private hidden: string[] = [];
  /** Whether the last process started with the Artifact tools (null before the first), and whether the conversation was compacted since its last message. */
  private artifactOn: boolean | null = null;
  private justCompacted = false;
  /** The window the last process was started with, as asked for (null before the first), and the model whose own window it was asked about. */
  private window: number | null = null;
  private windowReadFor: string | null = null;
  /** A turn is under way, one Claude Code started by itself too: that one makes the session `busy` only with its first words. */
  private inTurn = false;

  constructor(cfg: SessionConfig, ev: SessionEvents) {
    this.cfg = cfg;
    this.wanted = cfg.model;
    // Its model's own weekly limit may hold it on every account: then another model runs it (T-0310).
    this.cfg.model = accounts.modelFor(cfg.model);
    this.ev = ev;
    this.sessionId = cfg.resume;
    this.meter = new SpendMeter(!!cfg.resume, cfg.resume && cfg.spent?.sessionId === cfg.resume ? cfg.spent.total : null);
  }

  get accountId() { return this.cfg.accountId; }

  /** The model the session was made for; `cfg.model` runs instead while its own weekly limit holds it everywhere. */
  private readonly wanted: string;

  /** Run the wanted model again once it has room, or another while its own limit holds it on every account. */
  private followModel() {
    const model = accounts.modelFor(this.wanted);
    if (model === this.cfg.model) return;
    log.info(`[${this.cfg.label}] model ${this.cfg.model} -> ${model}`);
    this.cfg.model = model;
    if (this.q && !this.failingOver) void this.q.setModel(model).catch((e) => log.warn(`[${this.cfg.label}] setModel`, (e as Error).message));
  }

  /**
   * A usage limit stopped the session. A message that names the model's family holds that model only; a rejection
   * that was only the model's own limit (shared/modelLimit.ts) leaves the account free for other models.
   */
  private markLimit(text?: string) {
    const family = familyInLimitText(text, this.cfg.model);
    if (family) accounts.holdModel(this.cfg.accountId, family);
    accounts.markLimited(this.cfg.accountId, undefined, this.cfg.model);
  }

  /**
   * Before the session (re)starts or takes work, move it off an account a usage limit holds or the user switched off,
   * or onto the account its task is pinned to (agents/accountMove.ts). `begun`: the work is a task already under way.
   * False when it cannot go on now.
   */
  ready(begun = true): boolean {
    this.followModel();
    const r = accountStep({ id: this.cfg.accountId, live: !!this.q, busy: this.busy, model: this.cfg.model, provider: this.provider, pin: this.cfg.pin?.() ?? null, begun });
    if (r.step === 'keep') this.followServers();
    if (r.step !== 'move') return r.step === 'keep';
    const from = this.cfg.accountId;
    if (this.q) {
      // Between turns: the process ends here and the same session resumes on the other account with the next message.
      log.info(`[${this.cfg.label}] account ${from} (${r.why}); moving to ${r.to}`);
      this.input?.close();
      try { this.q.close(); } catch { /* ignore */ }
      this.q = null;
      this.input = null;
    }
    this.cfg.accountId = r.to;
    this.ev.onMove?.(from, r.to, r.why);
    return true;
  }

  /** Whose accounts can carry the session: Claude's, or an Ollama server's for an Ollama model (T-0365). */
  private get provider() {
    return providerOf(this.cfg.model, cachedModels().models);
  }

  /** The session runs on an Ollama server, not on Anthropic's API. */
  private get onOllama() {
    return accounts.get(this.cfg.accountId)?.provider === 'ollama';
  }

  /** Between turns, a process started with another bot's servers (or none) ends; the next message resumes it with the task's. */
  private followServers() {
    if (!this.cfg.servers) return;
    const wanted = this.cfg.servers()?.key ?? '';
    if (!needsRestart({ live: !!this.q, busy: this.busy, running: this.serversKey, wanted })) return;
    this.endProcess('bot MCP servers changed');
  }

  /** Between turns: the process ends, and the next message resumes the same conversation in a new one. */
  private endProcess(why: string) {
    log.info(`[${this.cfg.label}] ${why}; restarting between turns`);
    this.input?.close();
    try { this.q?.close(); } catch { /* ignore */ }
    this.q = null;
    this.input = null;
  }

  /** Whether a new process gets the Artifact tools: with the connectors on (not on Ollama), as the task wants. */
  private artifactWanted(): boolean {
    const on = !!this.cfg.connectors && !this.onOllama;
    if (!on || !this.cfg.artifacts) return on;
    return this.cfg.artifacts() ?? this.artifactOn ?? true;
  }

  /** The window a process that starts now is given. */
  private windowWanted() { return this.cfg.contextWindow?.() ?? CONTEXT_WINDOW; }

  /** The Artifact setting and the window of a process that starts now (start). */
  private pickSetup(keepTools: boolean) {
    const kept = keepTools && this.artifactOn !== null && !!this.cfg.connectors && !this.onOllama;
    this.artifactOn = kept ? this.artifactOn : this.artifactWanted();
    this.window = this.windowWanted();
    this.windowReadFor = null;
    this.inTurn = false;
    this.ev.onWindow?.(this.window);
  }

  /**
   * Before a message goes out: a live process between turns whose Artifact tools are no longer what the task wants, at
   * a point they may change (T-0531), or whose window is no longer the one in the settings (T-0727), is replaced by a
   * new one that resumes the conversation. Claude Code takes neither from a running process.
   */
  private renew(between = !this.busy) {
    // Background work belongs to the process: a run the Worker waits for is not ended for it.
    if (!this.q || !between || this.inTurn || this.background + this.shells > 0) return;
    if (this.artifactOn !== null && this.cfg.artifacts && artifactSwitch({ running: this.artifactOn, wanted: this.artifactWanted(), compacted: this.justCompacted })) {
      this.endProcess(`Artifact tools ${this.artifactOn ? 'off' : 'on'} for the task`);
      this.start();
    } else if (this.window !== null && this.window !== this.windowWanted()) {
      this.endProcess(`context window ${this.window} -> ${this.windowWanted()}`);
      // With the tools it had, so the conversation is still read from the prompt cache.
      this.start(true);
    }
  }

  /** The Claude model's own window, for the limit on screen: Claude Code answers from what it knows, with no request. */
  private async readModelWindow() {
    const q = this.q, asked = this.window;
    if (!q || asked === null || !this.ev.onModelWindow || this.onOllama || this.windowReadFor === this.cfg.model) return;
    this.windowReadFor = this.cfg.model;
    try {
      const own = (await q.getContextUsage?.({ detail: 'summary' }))?.rawMaxTokens;
      if (own && q === this.q) this.ev.onModelWindow(own, asked);
    } catch (e) {
      log.warn(`[${this.cfg.label}] context window read`, (e as Error).message);
    }
  }

  /**
   * Its account was switched off (T-0334). A turn in progress is interrupted, and its end resumes the same session on
   * another account the way a usage limit does (failover), or waits for one. Between turns nothing happens now: the
   * next message moves it (ready). A compaction under way is left to end first.
   */
  relocate() {
    if (!this.busy || !this.q || this.closed || this.failingOver || this.heldForCompact || this.compacting) return;
    log.info(`[${this.cfg.label}] account ${this.cfg.accountId} switched off; interrupting the turn to move it`);
    this.relocating = true;
    // Not interrupted (the turn had already finished): an unrelated error of a later end is not taken for the move.
    void this.q.interrupt().catch(() => { this.relocating = false; });
  }

  /**
   * `keepTools`: a process started only to compact keeps the Artifact setting of the last one, so the compaction reads
   * the large context from the cache; the task's own setting follows right after it (renew).
   */
  start(keepTools = false) {
    this.pickSetup(keepTools);
    this.input = new PushQueue<SDKUserMessage>();
    // Background work belongs to the process; a new one starts with none.
    this.background = 0;
    this.shells = 0;
    this.shellIds.clear();
    // Connectors belong to the process too: the new one is looked at after its first turn, from scratch.
    this.lastConnectorCheck = 0;
    this.connectorSeen.clear();
    this.reconnectTried.clear();
    this.interrupted = false;
    this.limitHit = false;
    const bot = this.cfg.servers?.() ?? null;
    this.serversKey = bot?.key ?? '';
    this.hidden = bot?.secrets ?? [];
    // A resumed process starts from the totals its transcript saved, which need not be what was counted (T-0495).
    if (this.sessionId) this.meter.resumed();
    this.q = query({ prompt: this.input, options: this.options(bot) });
    this.ev.onAccount?.(this.cfg.accountId);
    void this.consume(this.q);
  }

  /** What Claude Code is started with for this session on its current account; `bot` is the task's bot servers. */
  options(bot: BotServers | null = null): Options {
    return {
      model: this.cfg.model,
      cwd: this.cfg.cwd,
      // claude.ai connectors and artifacts need a claude.ai sign-in: none on an Ollama server.
      env: artifactEnv({ ...accounts.env(this.cfg.accountId, this.cfg.model), ...this.cfg.env }, this.artifactOn ?? (this.cfg.connectors && !this.onOllama)),
      systemPrompt: { type: 'preset', preset: 'claude_code', append: this.cfg.systemAppend },
      // Auto mode's safety check is Anthropic's: on an Ollama server auto mode is off and `auto` runs as `acceptEdits`.
      permissionMode: sessionMode(this.cfg.permissionMode ?? 'auto', this.onOllama),
      canUseTool: this.cfg.canUseTool && (async (name, input, opts) => sessionModeAnswer(await this.cfg.canUseTool!(name, input, opts), this.onOllama)),
      mcpServers: bot ? { ...this.cfg.mcpServers, ...bot.config } : this.cfg.mcpServers,
      // A bot server's env and headers hold its secrets: sent on stdin, never on Claude Code's command line.
      ...(bot ? { mcpServersDelivery: 'initialize' as const } : {}),
      disallowedTools: this.cfg.disallowedTools,
      allowedTools: this.cfg.allowedTools,
      settingSources: this.cfg.settingSources ?? [],
      plugins: pluginPath() ? [{ type: 'local', path: pluginPath()! }] : undefined,
      skills: 'all',
      effort: this.cfg.effort,
      additionalDirectories: this.cfg.additionalDirectories,
      hooks: this.cfg.hooks,
      tools: this.cfg.tools,
      settings: withoutAutoMode(sessionSettings(this.cfg.settings, this.cfg.connectors, this.onOllama ? compactWindow(this.windowWanted(), ctxOf(accounts.get(this.cfg.accountId)?.ollama, this.cfg.model)) : this.windowWanted(), this.cfg.artifacts ? this.artifactOn ?? undefined : undefined), this.onOllama),
      agents: this.cfg.agents,
      resume: this.sessionId ?? undefined,
      pathToClaudeCodeExecutable: claudeExecutable(),
      // Started here so the resource monitor knows whose process it is (T-0390); its error output goes to the log.
      spawnClaudeCodeProcess: spawnTracked(this.cfg.label, (d) => { if (d.trim()) log.warn(`[${this.cfg.label}]`, scrubSecrets(d.trim(), this.hidden).slice(0, 500)); }, undefined, this.cfg.limited),
    };
  }

  send(text: string) {
    if (this.closed) throw new Error(t('err.sessionClosed'));
    // Held until the compaction compactFirst asked for has ended (a limit there resumes on another account).
    if (this.heldForCompact) { this.heldForCompact.push(text); return; }
    this.renew();
    if (!this.busy) this.justCompacted = false;
    if (!this.q) this.start();
    // A Stop that came after its turn had ended stops nothing later.
    if (!this.busy) this.interrupted = false;
    this.busy = true;
    this.ev.onStatus?.('busy', '');
    if (this.interrupted) this.afterStop.push(text);
    this.input!.push(userMsg(text));
  }

  private sendInternal(text: string) {
    this.pendingInternal += 1;
    this.busy = true;
    this.input!.push(userMsg(text));
  }

  /** Summarize the conversation so far (/compact). The turn is hidden from the chat. */
  compact() {
    if (this.closed) return;
    if (!this.q) this.start(true);
    this.requestCompact();
  }

  /**
   * Compact before what is sent next, when the idle session's context is at or above `at`. What is sent meanwhile
   * goes out once the compaction has ended, whether it worked or not. Returns whether it compacts.
   * `known`: the context size the owner saw last, for a session reopened since (it reads none before its first turn).
   * `why`: for the log, 'before the next task' or 'while idle' (T-0521).
   */
  compactFirst(at: number, known = 0, why = 'before the next task') {
    if (!this.contextTokens) this.contextTokens = known;
    if (this.closed || this.busy || this.heldForCompact || !this.sessionId || !shouldCompact(this.contextTokens, this.compactFloor, at)) return false;
    if (!this.q) this.start(true);
    log.info(`[${this.cfg.label}] context ${this.contextTokens} >= ${at}, compacting ${why}`);
    this.heldForCompact = [];
    this.idleOnly = why === 'while idle';
    this.requestCompact();
    return true;
  }

  private heldForCompact: string[] | null = null;
  /** The compaction compactFirst asked for is an idle Worker's (T-0521): a limit there gives it up, never moves it. */
  private idleOnly = false;

  /** The compaction under way was asked for by compactFirst, before a new task: the next message is that task's. */
  get compactingForTask() { return this.heldForCompact !== null; }

  /** What compactFirst held, now that its compaction is over. */
  private takeHeld() {
    const h = this.heldForCompact ?? [];
    this.heldForCompact = null;
    this.idleOnly = false;
    return h;
  }

  private requestCompact() {
    this.ev.onStatus?.('busy', '');
    this.beginCompact();
    this.sendInternal(compactCommand(this.cfg.compactInstructions));
  }

  private beginCompact() {
    this.compacting = { from: this.contextTokens };
    this.ev.onCompact?.({ phase: 'start', tokens: this.contextTokens });
  }

  /**
   * Claude Code said something only a compaction says: while a /compact waits, this turn is that compaction's. The
   * boundary of a manual compaction (only the app sends /compact) says so in any turn; how a compaction ended, and
   * Claude Code's own text about one, only in a turn the model has not spoken in, since its own compaction in the
   * middle of the model's turn says the same.
   */
  private compactSignal(manual = false) {
    if (this.pendingInternal > 0 && (manual || !this.modelSpoke)) this.internalTurn = true;
  }

  /** A usage limit also holds the account, so the turn's result can retry the compaction on another one. */
  private failCompact(error: string) {
    this.compacting = null;
    this.compactFailure = error;
    // Only where a judged turn may follow it: before a task (the held message goes next), or Claude Code's own in the
    // middle of a turn. Not the app's /compact after a task, nor an idle Worker's: the next turn is a new task's own.
    if ((this.heldForCompact !== null && !this.idleOnly) || this.pendingInternal === 0) this.compactFailedSince = true;
    const limited = LIMIT_RE.test(error);
    if (limited) this.markLimit(error);
    // The SDK may give no reason, and the fallback reason is these same words.
    log.warn(`[${this.cfg.label}] compaction failed`, error === 'compaction failed' ? '(no reason given)' : error.slice(0, 300));
    this.ev.onCompact?.({ phase: 'failed', error, limited });
  }

  /** Change the effort level, live if the session is running, otherwise for its next start. */
  setEffort(effort: Options['effort']) {
    if (!effort || effort === this.cfg.effort) return;
    this.cfg.effort = effort;
    if (this.q && typeof effort === 'string') {
      this.q.applyFlagSettings({ effortLevel: effort }).catch((e) => log.warn(`[${this.cfg.label}] effort`, (e as Error).message));
    }
  }

  /** Switch permission mode, live if the session is running, otherwise for its next start. */
  async setMode(mode: PermissionMode) {
    if ((this.cfg.permissionMode ?? 'auto') === mode) return;
    this.cfg.permissionMode = mode;
    if (this.q) await this.q.setPermissionMode(sessionMode(mode, this.onOllama)).catch((e) => log.warn(`[${this.cfg.label}] mode`, (e as Error).message));
  }

  /**
   * A message was sent for the Worker to read now (T-0604, shared/longCommand.ts). Claude Code gives it to the model
   * only when the running command ends, so a long one moves to the background, and a shorter one once it is long. Not
   * on an Ollama server, nor for a subagent's commands.
   */
  makeWay() {
    if (this.onOllama || !this.busy || this.interrupted) this.inWay = Promise.resolve([]);
    else {
      this.inWay = Promise.all([...this.commands].map(async ([id, c]): Promise<CommandInWay | null> => {
        c.wanted = true;
        const said = { command: scrubSecrets(c.command, this.hidden), ms: c.taskId ? Date.now() - c.at : null };
        if (said.ms !== null && !moveIn(said.ms)) {
          if (await this.moveCommand(id)) return { ...said, way: 'moved' };
          // Not moved because it ended just then: nothing is in the way.
          return this.commands.get(id) === c ? { ...said, way: 'stays' } : null;
        }
        this.moveLater(id);
        return { ...said, way: 'soon' };
      })).then((list) => list.filter((x) => x !== null));
    }
    return this.inWay;
  }

  /** What the last makeWay found running, once Claude Code has said whether it moved. */
  commandsInWay() { return this.inWay; }

  /** A message waits for this command: move it once it is long. One that has not started yet is looked at when it does. */
  private moveLater(id: string) {
    const c = this.commands.get(id);
    if (!c?.taskId) return;
    setTimeout(() => {
      if (this.commands.get(id) === c && !this.interrupted && !this.closed) void this.moveCommand(id);
    }, moveIn(Date.now() - c.at)).unref();
  }

  /** Asked once for messages that come together: Claude Code says no for a command that has just moved. */
  private async moveCommand(id: string): Promise<boolean> {
    const c = this.commands.get(id);
    if (!c?.taskId) return false;
    c.moving ??= this.askToMove(id, c.taskId);
    const moved = await c.moving;
    if (!moved) c.moving = undefined;
    return moved;
  }

  private async askToMove(id: string, taskId: string): Promise<boolean> {
    const { q } = this;
    if (!q) return false;
    // Known before Claude Code lists it, so that a Stop right after stops it too.
    this.shellIds.add(taskId);
    const moved = await withLimit(MOVE_ANSWER_MS, undefined, () => q.backgroundTasks(id)).catch((e) => {
      log.warn(`[${this.cfg.label}] move to background`, (e as Error).message);
      return false;
    });
    log.info(`[${this.cfg.label}] running command ${moved ? 'moved to the background for a message' : 'not moved to the background'}`);
    return !!moved;
  }

  /** End the background commands (T-0604): neither an interrupted turn nor, on Windows, a closed process stops them. */
  stopCommands() {
    const ids = [...this.shellIds];
    this.shellIds.clear();
    if (this.onOllama) return;
    for (const id of ids) void this.q?.stopTask(id).catch((e) => log.warn(`[${this.cfg.label}] stop background command`, (e as Error).message));
  }

  async interrupt() {
    if (this.busy) this.interrupted = true;
    this.stopCommands();
    try { await this.q?.interrupt(); } catch { /* already finished */ }
  }

  /** The models Claude Code offers this session's account, or null when no session is running. */
  async supportedModels(): Promise<{ id: string; name: string }[] | null> {
    if (!this.q) return null;
    try {
      const list = await Promise.race([this.q.supportedModels(), new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 10_000))]);
      return list.map((m) => ({ id: m.resolvedModel ?? m.value, name: m.displayName }));
    } catch (e) {
      log.warn(`[${this.cfg.label}] models`, (e as Error).message);
      return null;
    }
  }

  /** The messages it holds but has not run (sent after a Stop, or held for a compaction), taken out of it (T-0494). */
  takeQueued(): string[] {
    const out = [...this.afterStop, ...(this.heldForCompact ?? [])];
    this.afterStop = [];
    if (this.heldForCompact) this.heldForCompact = [];
    return out;
  }

  close() {
    this.closed = true;
    if (this.heldForCompact?.length) log.warn(`[${this.cfg.label}] closed while compacting; ${this.heldForCompact.length} message(s) not sent`);
    this.heldForCompact = null;
    this.input?.close();
    try { this.q?.close(); } catch { /* ignore */ }
    this.q = null;
  }

  private async consume(q: Query) {
    try {
      for await (const m of q) {
        if (q !== this.q) break;
        this.handle(m);
      }
      if (q === this.q && !this.closed && !this.failingOver) {
        // Ended while the input queue is open: the process died. The next send resumes it.
        this.endComment();
        this.q = null;
        this.busy = false;
        this.turnGone();
        if (this.compacting) this.failCompact('Claude Code ended');
        this.compactFailure = null;
        this.pendingInternal = 0;
        // What waited for its compaction starts the next process now: nothing else would send it.
        const held = this.takeHeld();
        if (held.length && this.ready()) held.forEach((x) => this.send(x));
        else this.ev.onStatus?.('idle', '');
        // Its account went off meanwhile and no other can take it: it waits for one.
        if (held.length && !this.busy) this.ev.onLimited?.(held);
      }
    } catch (e) {
      if (q !== this.q || this.closed) return;
      const msg = (e as Error).message ?? String(e);
      log.error(`[${this.cfg.label}] session error`, msg);
      this.endComment();
      this.q = null;
      this.busy = false;
      this.turnGone();
      this.compactFailure = null;
      if (LIMIT_RE.test(msg)) {
        this.markLimit(msg);
        return void this.failover();
      }
      // The compaction went with the process: what waited for it would wait for ever, so it goes back to the owner.
      // Nor does its /compact still come: the next process's turns are the agent's own.
      this.compacting = null;
      this.pendingInternal = 0;
      this.ev.onStatus?.('error', msg.slice(0, 300), this.takeHeld());
    }
  }

  /** The process ended in the middle of a turn: nothing of that turn, nor its background work, belongs to the next process. */
  private turnGone() {
    this.internalTurn = false;
    this.modelSpoke = false;
    this.relocating = false;
    this.turnText = [];
    this.ghCalls.clear();
    this.publishCalls.clear();
    this.commands.clear();
    this.shellIds.clear();
    this.background = 0;
    this.shells = 0;
  }

  /** The comment turn is over: say whether it was answered. */
  private endComment() {
    const c = this.comment;
    if (!c) return;
    this.comment = null;
    this.commentCalls.clear();
    const replied = this.commentReplied;
    this.commentReplied = false;
    this.ev.onArtifactComment?.({ phase: 'end', comment: c, replied });
  }

  private handle(m: SDKMessage) {
    switch (m.type) {
      case 'system':
        if (m.subtype === 'init') {
          this.sessionId = m.session_id;
          this.ev.onInit?.(m.session_id);
          this.inTurn = true;
          void this.readModelWindow();
        } else if (m.subtype === 'compact_boundary') {
          const meta = m.compact_metadata;
          const from = meta?.pre_tokens || this.compacting?.from || this.contextTokens;
          if (meta?.trigger === 'manual') this.compactSignal(true);
          this.compacting = null;
          // It worked after all (again, on another account after a limit).
          this.compactFailedSince = false;
          this.floorPending = true;
          // Only the app's: Claude Code's own compaction comes in the middle of a turn that goes on growing.
          this.justCompacted = meta?.trigger === 'manual';
          this.contextTokens = meta?.post_tokens ?? Math.round(this.contextTokens / 4);
          this.ev.onContext?.(this.contextTokens);
          this.ev.onCompact?.({ phase: 'done', from, to: this.contextTokens });
        } else if (m.subtype === 'status') {
          // Claude Code reports its own compaction, and how any compaction ended, on status messages.
          const st = m as SDKStatusMessage;
          if (st.status === 'compacting' && !this.compacting) this.beginCompact();
          else if (st.compact_result === 'failed') this.failCompact(st.compact_error || 'compaction failed');
          if (st.compact_result) this.compactSignal();
        } else if (m.subtype === 'local_command_output' && this.compacting && this.pendingInternal > 0) {
          // The app's /compact may answer here; its text says why it failed.
          this.compactSignal();
          this.turnText.push(m.content);
        } else if (m.subtype === 'task_started') {
          const c = m.tool_use_id ? this.commands.get(m.tool_use_id) : undefined;
          if (c && !c.taskId) {
            c.taskId = m.task_id;
            c.at = startedAt(c.at, Date.now());
            if (c.wanted) this.moveLater(m.tool_use_id!);
          }
        } else if (m.subtype === 'background_tasks_changed') {
          this.shellIds = new Set(shellTasks(m.tasks).map((x) => x.task_id));
          const n = liveAgents(m.tasks);
          const sh = liveShells(m.tasks);
          if (n !== this.background || sh !== this.shells) {
            this.background = n;
            this.shells = sh;
            this.ev.onBackground?.(n, sh);
          }
        }
        return;
      case 'user': {
        // Claude Code's own user-role messages: tool results, and the comment turns it starts (artifactComment.ts).
        if (m.parent_tool_use_id || (m as { isReplay?: boolean }).isReplay) return;
        const content = m.message.content;
        if (Array.isArray(content)) {
          for (const b of content as any[]) {
            if (b?.type === 'tool_result') this.commands.delete(b.tool_use_id);
            if (b?.type === 'tool_result' && this.commentCalls.has(b.tool_use_id) && !b.is_error) this.commentReplied = true;
            const gh = b?.type === 'tool_result' ? this.ghCalls.get(b.tool_use_id) : undefined;
            if (gh) {
              this.ghCalls.delete(b.tool_use_id);
              if (!b.is_error) this.ev.onPrComments?.(gh.use, toolResultText(b.content), gh.at);
            }
            const pub = b?.type === 'tool_result' ? this.publishCalls.get(b.tool_use_id) : undefined;
            if (pub) {
              this.publishCalls.delete(b.tool_use_id);
              const url = b.is_error ? null : publishedUrl(pub, toolResultText(b.content));
              if (url) this.ev.onPublished?.({ url, path: pub.path });
            }
          }
        }
        const c = parseArtifactComment(userMessageText(content));
        if (c) {
          this.endComment();
          this.comment = c;
          this.ev.onArtifactComment?.({ phase: 'start', comment: c, replied: false });
        }
        return;
      }
      case 'rate_limit_event':
        accounts.applyEvent(this.cfg.accountId, m.rate_limit_info as any);
        return;
      case 'assistant': {
        if (m.parent_tool_use_id) return;
        // A turn the session started by itself (a background subagent finished) is work too.
        if (!this.busy) {
          this.busy = true;
          this.ev.onStatus?.('busy', '');
        }
        if (m.message.model !== SYNTHETIC) this.modelSpoke = true;
        else if (m.error !== 'rate_limit' && this.compacting && /compact/i.test(assistantText(m.message.content))) this.compactSignal();
        if (m.error === 'rate_limit') {
          this.markLimit((m.message.content as any[]).map((b) => (b?.type === 'text' ? b.text : '')).join('\n'));
          this.limitHit = true;
          return;
        }
        const u: any = m.message.usage;
        if (u) {
          const t = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0);
          if (t > 0) {
            this.contextTokens = t;
            if (this.floorPending) { this.compactFloor = t; this.floorPending = false; }
            this.ev.onContext?.(t);
          }
        }
        for (const b of m.message.content as any[]) {
          if (b.type === 'text' && b.text?.trim()) {
            this.turnText.push(b.text);
            if (!this.internalTurn) this.ev.onText?.(b.text);
          } else if (b.type === 'tool_use') {
            if (this.comment && writesComment(b.name, b.input)) this.commentCalls.add(b.id);
            const gh = ghCommentUse(b.name, b.input);
            if (gh) this.ghCalls.set(b.id, { use: gh, at: new Date().toISOString() });
            const pub = publishUse(b.name, b.input);
            if (pub) this.publishCalls.set(b.id, pub);
            if (waitsForShell(b.name, b.input)) this.commands.set(b.id, { command: String(b.input?.command ?? ''), at: Date.now(), taskId: null, wanted: false });
            this.ev.onTool?.(b.name, summarizeTool(b.name, b.input));
          }
        }
        return;
      }
      case 'result': {
        this.inTurn = false;
        const isError = m.subtype !== 'success' || (m as any).is_error;
        let text = m.subtype === 'success' ? (m.result ?? '') : (m.errors ?? []).join('\n');
        // On an Ollama server, an error about the server says which and why; an overloaded one is held like a limit.
        // Not for a turn that was stopped or moved: its error is the stop's, not the server's.
        const cutOff = this.interrupted || this.relocating || ABORTED.has((m as any).terminal_reason);
        const fault = isError && !cutOff && this.onOllama ? turnFault(text, (m as any).api_error_status) : null;
        if (fault) {
          accounts.ollamaFailed(this.cfg.accountId, fault);
          if (fault !== 'busy' && fault !== 'limit') text = `${ollamaFaultText(fault, accounts.get(this.cfg.accountId)?.ollama?.url ?? '')}\n${text}`;
        }
        const finalText = this.turnText.length ? this.turnText[this.turnText.length - 1] : text;
        // A report is never a compaction's: the agent's own turn was taken for one because the /compact went in while
        // Claude Code was already on that turn (T-0134). The compaction's own result is still to come.
        // Nor is a turn the model spoke in: one Claude Code started by itself first, such as the notice of a shell the
        // last session left that a resumed session hears before the /compact it was sent (T-0386 F1).
        const internal = (this.internalTurn || (this.pendingInternal > 0 && !this.modelSpoke)) && !REPORT_RE.test(finalText || text);
        if (internal) this.pendingInternal = Math.max(0, this.pendingInternal - 1);
        // The /compact sent is still to come after a turn that was not its own.
        const compactWaits = !internal && this.pendingInternal > 0;
        this.internalTurn = false;
        this.modelSpoke = false;
        this.turnText = [];
        this.ghCalls.clear();
        this.publishCalls.clear();
        this.commands.clear();
        this.countSpend(m);
        this.endComment();
        // A /compact that ends without a boundary did not compact. Claude Code says why in its text ("Error during compaction: ...").
        if (internal && this.compacting) this.failCompact(finalText || text || 'compaction failed');
        const compactLimited = internal && this.compactFailure !== null && LIMIT_RE.test(this.compactFailure);
        this.compactFailure = null;
        if (compactLimited) {
          void this.failover(true);
          return;
        }
        // A turn the user stopped ended for that reason, whatever it said; one a limit cut off says so in its error
        // (with is_error, a success result's text is the error), never in what the assistant wrote.
        const userStop = this.interrupted;
        // A /compact the user stopped did not fail: what follows is judged as usual.
        if (userStop && internal) this.compactFailedSince = false;
        const stopped = userStop || ABORTED.has((m as any).terminal_reason);
        const limitHit = this.limitHit;
        const relocating = this.relocating;
        this.interrupted = false;
        this.limitHit = false;
        this.relocating = false;
        if (isError && !stopped && (limitHit || fault === 'busy' || fault === 'limit' || (m as any).api_error_status === 429 || LIMIT_RE.test(text))) {
          if (!fault) this.markLimit(text);
          void this.failover();
          return;
        }
        // Cut off because its account was switched off: the turn goes on elsewhere, so it is no turn end.
        if (relocating && !userStop && (stopped || isError)) {
          void this.failover(false, 'off');
          return;
        }
        let queued = ((m as any).queued_turn_count ?? 0) > 0 || compactWaits;
        // Stop means stop: what was sent after the stopped turn would start the next one, so it goes with it.
        const resend = this.afterStop;
        this.afterStop = [];
        let compactDropped = false;
        if (queued && userStop) {
          this.dropQueued();
          queued = false;
          // The /compact went with it: it never ran.
          if (compactWaits) {
            this.pendingInternal = 0;
            this.failCompact('Stopped');
            this.compactFailure = null;
            this.compactFailedSince = false;
            compactDropped = true;
          }
        }
        // The compaction compactFirst asked for is over: what waited for it goes out now. A Stop stopped only the
        // compaction; the task it waited for has not started yet.
        if ((internal || compactDropped) && this.heldForCompact) {
          const held = this.takeHeld();
          // The task's Artifact setting takes over now, while the context is small (T-0531).
          if (held.length) this.renew(true);
          if (held.length) this.justCompacted = false;
          if (held.length && this.q) {
            held.forEach((x) => this.input!.push(userMsg(x)));
            queued = true;
          } else if (held.length) {
            setImmediate(() => { if (!this.closed) held.forEach((x) => this.send(x)); });
          }
        }
        this.busy = queued;
        // Carried past an internal or queued turn to the one the owner judges.
        const compactFailed = this.compactFailedSince;
        if (!internal && !queued) this.compactFailedSince = false;
        this.ev.onTurnEnd?.({ text: finalText || text, isError, internal, queued, background: this.background + this.shells > 0, compactFailed });
        // What was sent once Stop was pressed is new work, not part of the stopped turn: it goes out after the
        // stopped turn has settled.
        if (resend.length && !this.q) {
          setImmediate(() => {
            if (this.closed) return;
            if (this.ev.onResend) this.ev.onResend(resend);
            else resend.forEach((r) => this.send(r));
          });
        }
        void this.readPlanUsage();
        void this.checkConnectors();
        // A failed /compact is not a failed turn: the session stays usable and its task goes on.
        const failed = isError && !internal;
        if (!this.busy) this.ev.onStatus?.(failed ? 'error' : 'idle', failed ? text.slice(0, 300) : '');
        // After onTurnEnd, so the owner's threshold sees what the turn settled (a finished task).
        const compactAt = this.cfg.compactAt?.() ?? COMPACT_AT;
        // Not again right after a compaction that left the context above the threshold.
        // Nor after a turn that said nothing: Claude Code ends one for a notice (a shell the last session left) while
        // the message sent with it may still be on its way into the next turn.
        if (!internal && !isError && !!(finalText || text).trim() && shouldCompact(this.contextTokens, this.compactFloor, compactAt) && !this.busy) {
          log.info(`[${this.cfg.label}] context ${this.contextTokens} >= ${compactAt}, compacting`);
          this.requestCompact();
        }
        return;
      }
      default:
        return;
    }
  }

  /** total_cost_usd and modelUsage are running totals for the session; report only what this turn added. */
  private countSpend(m: Extract<SDKMessage, { type: 'result' }>) {
    // Claude Code prices an unknown model as a Claude one; an Ollama server charges nothing per token here.
    const spend = spendOf(m);
    if (this.onOllama) spend.costUsd = 0;
    const turn = this.meter.take(spend, turnTokensOf(m));
    if (!turn || !this.sessionId || !this.meter.total) return;
    this.ev.onSpend?.(turn, { sessionId: this.sessionId, total: this.meter.total });
  }

  /** After each turn, read this account's plan usage (experimental API; failures are ignored). */
  private lastUsageRead = 0;
  private async readPlanUsage() {
    if (!this.q || Date.now() - this.lastUsageRead < 60_000) return;
    this.lastUsageRead = Date.now();
    try {
      const u = await (this.q as any).usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET?.({ skipBehaviors: true });
      if (u?.rate_limits_available && u.rate_limits) accounts.applyUsage(this.cfg.accountId, u.rate_limits);
    } catch (e) {
      log.warn(`[${this.cfg.label}] usage read`, (e as Error).message);
    }
  }

  /**
   * After a turn, look at the claude.ai connectors (at most once a minute): log what changed, and reconnect one that
   * failed (at most every 5 minutes). Claude Code reconnects one that dropped by itself; one that needs a sign-in
   * stays so, and the agent says so when it needs it. Failures are ignored.
   */
  private lastConnectorCheck = 0;
  private connectorSeen = new Map<string, string>();
  private reconnectTried = new Map<string, number>();
  private async checkConnectors() {
    if (!this.q || !this.cfg.connectors || Date.now() - this.lastConnectorCheck < CONNECTOR_CHECK_MS) return;
    this.lastConnectorCheck = Date.now();
    const q = this.q;
    try {
      const st = await q.mcpServerStatus();
      // Closed or restarted meanwhile: these statuses are of a process that is gone.
      if (this.q !== q) return;
      for (const line of connectorChanges(st, this.connectorSeen)) log.info(`[${this.cfg.label}] connector ${line}`);
      for (const name of toReconnect(st, this.reconnectTried, Date.now())) {
        this.reconnectTried.set(name, Date.now());
        log.info(`[${this.cfg.label}] reconnecting ${name}`);
        void Promise.resolve().then(() => q.reconnectMcpServer(name)).catch((e) => log.warn(`[${this.cfg.label}] reconnect ${name}`, (e as Error).message));
      }
    } catch (e) {
      log.warn(`[${this.cfg.label}] connector status`, (e as Error).message);
    }
  }

  /**
   * Throw away input the session has not started on: the process (and its queue) is closed, and the next send
   * resumes the same conversation in a new one.
   */
  private dropQueued() {
    log.info(`[${this.cfg.label}] stopped; queued input dropped`);
    this.input?.close();
    try { this.q?.close(); } catch { /* ignore */ }
    this.q = null;
    this.input = null;
  }

  /**
   * The current account hit its limit, or was switched off (`why`): resume the same session on another account.
   * compact: retry the /compact the limit stopped. A task pinned to its account (T-0334) never moves: it waits.
   */
  private async failover(compact = false, why: 'limit' | 'off' = 'limit') {
    if (this.failingOver || this.closed) return;
    this.failingOver = true;
    try {
      const old = this.cfg.accountId;
      const pinned = !!this.cfg.pin?.();
      // Another account with room for this model; else, when only the model's own limit holds it, another model.
      // An idle Worker's compaction with nothing waiting for it is given up: on another account it would read its whole
      // context without the cache, for a task that may never come (T-0521).
      const giveUp = this.idleOnly && !this.heldForCompact?.length;
      let next = pinned || giveUp ? null : accounts.pick(old, this.provider, this.cfg.model);
      if (!next && !pinned && !giveUp) {
        this.followModel();
        if (this.cfg.model !== this.wanted) next = accounts.pick(undefined, this.provider, this.cfg.model);
      }
      this.input?.close();
      try { this.q?.close(); } catch { /* ignore */ }
      this.q = null;
      // A /compact still queued behind the turn the limit cut off (T-0392) went with the process: it is asked again.
      const lost = this.pendingInternal > 0;
      this.pendingInternal = 0;
      if (lost && !compact) {
        this.compacting = null;
        compact = true;
      }
      if (!next) {
        // Every account is held by a limit or off, or the pinned one is: the owner picks this up again when it can.
        this.busy = false;
        this.ev.onStatus?.('idle', '');
        // A failed compaction cut nothing off: it is tried again after a later turn, or by Claude Code mid-turn.
        // What waited for it goes back to the owner, which holds it until the limit resets.
        const held = this.takeHeld();
        if (!compact || held.length) this.ev.onLimited?.(held);
        return;
      }
      log.info(`[${this.cfg.label}] failover (${why}) ${old} -> ${next.id}`);
      this.cfg.accountId = next.id;
      if (next.id !== old) this.ev.onMove?.(old, next.id, why);
      this.start();
      if (compact) return this.requestCompact();
      // The continued work should be visible, so this is not an internal turn.
      this.busy = true;
      this.input!.push(userMsg(next.id === old
        ? 'This session was switched to another model because of a usage limit. Continue the work where you left off.'
        : why === 'off'
          ? 'This session was resumed on another account because its account was switched off. Continue the work where you left off.'
          : 'This session was resumed on another account because of a usage limit. Continue the work where you left off.'));
    } finally {
      this.failingOver = false;
    }
  }
}

type BgTask = { task_type: string; ambient?: boolean };
const isAgent = (x: BgTask) => /agent|workflow/.test(x.task_type);

/** Background subagents and workflows in a background_tasks_changed list. Ambient tasks (watchers) are not activity. */
export function liveAgents(tasks: BgTask[]) {
  return tasks.filter((x) => !x.ambient && isAgent(x)).length;
}

/** The other live background tasks: shells, monitors, MCP tasks. Each wakes the session when it ends. */
function shellTasks<T extends BgTask>(tasks: T[]) {
  return tasks.filter((x) => !x.ambient && !isAgent(x));
}
export function liveShells(tasks: BgTask[]) { return shellTasks(tasks).length; }

export function summarizeTool(name: string, input: any, max = 140): string {
  try {
    if (runsCommand(name, input)) return `$ ${String(input.command ?? '').slice(0, max)}`;
    switch (name) {
      case 'Read': case 'Write': case 'Edit': case 'NotebookEdit': return `${name} ${input.file_path ?? input.notebook_path ?? ''}`;
      case 'Grep': return `Grep ${input.pattern ?? ''}`;
      case 'Glob': return `Glob ${input.pattern ?? ''}`;
      case 'WebFetch': return `WebFetch ${input.url ?? ''}`;
      case 'WebSearch': return `WebSearch ${input.query ?? ''}`;
      // Watching a socket; one that runs a command is a shell line (above).
      case 'Monitor': return `Monitor ${input.ws?.url ?? ''}`;
      case 'Agent': case 'Task': return `Agent ${input.description ?? ''}`;
      // The bot builder's dry run: the folder whose script it runs (T-0321).
      case BOT_DRY_RUN_TOOL: return `bot_dry_run ${input.dir ?? ''}${input.bot ? ` (${input.bot})` : ''}`;
      default: return name.replace(/^mcp__board__/, '');
    }
  } catch {
    return name;
  }
}
