// A stand-in for a Claude Code or Codex session that follows a script instead of a model (decision 127).
// With OMA_FAKE_AGENT=1 every agent in the app is one of these: no account is used (accounts a test registers are
// only routed, T-0334), nothing is sent anywhere,
// and the app's own paths (permissions, questions, plans, results, slots) run exactly as they do for a real agent.

import fs from 'node:fs';
import path from 'node:path';
import type { CanUseTool } from '@anthropic-ai/claude-agent-sdk';
import { FAKE_DEFAULT_REPORT, fakeReport, parseFakeScript, type FakeStep } from '../../shared/fakeScript';
import type { BotTools, StepsFn } from './workerTools';
import type { BotServers, SessionEvents } from './session';
import { run } from '../util';
import { shouldCompact } from '../../shared/context';
import { providerOf } from '../../shared/models';
import { accounts } from '../accounts';
import { cachedModels } from '../models';
import { accountStep, type MoveWhy } from './accountMove';

/** How long the fake agent's pretend compaction takes. */
const FAKE_COMPACT_MS = 400;

export interface FakeSessionConfig {
  label: string;
  model: string;
  cwd: string;
  /** Null with no account registered (most tests); with accounts, the one it runs on, moved as a real session is. */
  accountId: string | null;
  /** The account its task is pinned to (T-0334). */
  pin?: () => string | null;
  resume: string | null;
  /** The owner's real permission, question and plan handler: the script's asks go through it. */
  canUseTool?: CanUseTool;
  permissionMode?: string;
  /** Dispatcher only: creates a task the way its create_task tool does, and says what happened. */
  createTask?: (a: { title: string; prompt: string; kind: 'code' | 'other'; repo?: string; skills?: string[]; account?: string; hold?: boolean; permission?: string; scope?: { target: string; change: string; keep: string }; topic?: string }) => Promise<string>;
  /** Dispatcher only: an "ask" step posts a decision card the way its request_decision tool does. */
  decide?: (a: { question: string; options?: string[]; recommended?: string; needs_user?: boolean; refs?: { link: string; option: string }[]; questions?: { key: string; question: string; options: string[]; recommended?: string }[]; deadline_minutes?: number }) => void;
  /** Dispatcher only: a "recard" step changes its last open card the way its update_decision tool does. */
  recard?: (a: { question: string; options: string[] }) => void;
  /** Dispatcher only: suggest_replies, and close_replies on its last message with open buttons (T-0871). */
  suggest?: (r: { label: string; text?: string }[]) => void;
  settle?: (answered: boolean) => void;
  /** Dispatcher only: the sleep_when_done tool; returns its answer. */
  sleep?: (on: boolean) => string;
  /** Dispatcher only: any of its board tools by name; returns its answer. */
  board?: (tool: string, args: Record<string, unknown>) => Promise<string>;
  /** Worker only: its set_steps and step_done tools. */
  steps?: StepsFn;
  /** Worker only: the task's record, given back after a compaction (the real session's SessionStart hook). */
  carry?: () => string | null;
  /** Worker only: the bot builder's tools (main/botBuild.ts). */
  bot?: BotTools;
  /** Worker only: the MCP servers of its task's bot (T-0344), as a real session would start with them now. */
  servers?: () => BotServers | null;
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
});

export class FakeSession {
  cfg: FakeSessionConfig;
  ev: SessionEvents;
  sessionId: string | null;
  contextTokens = 0;
  busy = false;
  closed = false;
  background = 0;
  shells = 0;
  private queue: string[] = [];
  private abort: AbortController | null = null;
  /** Its account was switched off during this turn (relocate). */
  private relocating = false;
  /** Its account was reported to its owner. */
  private placed = false;

  constructor(cfg: FakeSessionConfig, ev: SessionEvents) {
    this.cfg = cfg;
    this.ev = ev;
    this.sessionId = cfg.resume;
  }

  get accountId() { return this.cfg.accountId; }

  /** With accounts registered, like AgentSession.ready: keep its account, move (it resumes there), or wait. */
  ready(begun = true) {
    const pin = this.cfg.pin?.() ?? null;
    if (!this.cfg.accountId && !pin) return true;
    const r = accountStep({ id: this.cfg.accountId, live: true, busy: this.busy, model: this.cfg.model, provider: providerOf(this.cfg.model, cachedModels().models), pin, begun });
    if (r.step !== 'move') return r.step === 'keep';
    this.moveTo(r.to, r.why);
    return true;
  }

  /** Like AgentSession.relocate: the turn in progress stops, and goes on on another account or waits for one. */
  relocate() {
    if (!this.busy || this.closed || !this.abort) return;
    this.relocating = true;
    this.abort.abort();
  }

  private moveTo(to: string, why: MoveWhy) {
    const from = this.cfg.accountId;
    this.cfg.accountId = to;
    this.ev.onMove?.(from, to, why);
    this.ev.onAccount?.(to);
  }

  start() {
    if (!this.sessionId) this.sessionId = `fake-${this.cfg.label}-${Date.now().toString(36)}`;
    this.ev.onInit?.(this.sessionId);
    this.ev.onAccount?.(this.cfg.accountId);
  }

  send(text: string) {
    if (this.closed) return;
    this.queue.push(text);
    if (this.compactingFirst) return;
    if (!this.busy) void this.drain();
  }

  compact() { /* nothing to compact */ }

  /** The task's record given back after the last pretend compaction in a turn. */
  carried: string | null = null;
  get compactingForTask() { return this.compactingFirst; }

  /** Like AgentSession.compactFirst: a short pretend compaction to a quarter, and what is sent meanwhile waits for it. */
  private compactingFirst = false;
  private floor = 0;
  compactFirst(at: number, known = 0, _why = '') {
    if (!this.contextTokens) this.contextTokens = known;
    if (this.closed || this.busy || this.compactingFirst || !shouldCompact(this.contextTokens, this.floor, at)) return false;
    const from = this.contextTokens;
    this.compactingFirst = true;
    this.ev.onStatus?.('busy', '');
    this.ev.onCompact?.({ phase: 'start', tokens: from });
    setTimeout(() => {
      this.compactingFirst = false;
      if (this.closed) return;
      this.contextTokens = this.floor = Math.round(from / 4);
      this.ev.onContext?.(this.contextTokens);
      this.ev.onCompact?.({ phase: 'done', from, to: this.contextTokens });
      if (this.queue.length) void this.drain();
      else this.ev.onStatus?.('idle', '');
    }, FAKE_COMPACT_MS);
    return true;
  }
  setEffort() { /* no model */ }
  async setMode(mode: string) { this.cfg.permissionMode = mode; }
  async interrupt() { this.abort?.abort(); }
  async supportedModels() { return null; }

  close() {
    this.closed = true;
    this.queue = [];
    this.abort?.abort();
  }

  private async drain() {
    this.busy = true;
    this.ev.onStatus?.('busy', '');
    // Like AgentSession.start: the account it opened on, once registered accounts place it.
    if (this.cfg.accountId && !this.placed) { this.placed = true; this.ev.onAccount?.(this.cfg.accountId); }
    while (this.queue.length && !this.closed) {
      const text = this.queue.shift()!;
      const r = await this.turn(text);
      if (this.closed) break;
      if (this.relocating) {
        // Its account was switched off: on to another one with the same message a real session gets, or wait.
        this.relocating = false;
        const next = this.cfg.pin?.() ? null : accounts.pick(this.cfg.accountId, providerOf(this.cfg.model, cachedModels().models), this.cfg.model);
        if (!next) {
          this.busy = false;
          this.ev.onStatus?.('idle', '');
          this.ev.onLimited?.();
          return;
        }
        this.moveTo(next.id, 'off');
        this.queue.unshift('This session was resumed on another account because its account was switched off. Continue the work where you left off.');
        continue;
      }
      this.ev.onTurnEnd?.({ text: r.text, isError: r.isError, internal: false, queued: this.queue.length > 0 });
    }
    this.busy = false;
    if (!this.closed) this.ev.onStatus?.('idle', '');
  }

  /** One turn: the message's steps in order, then its report as the turn's last message. */
  private async turn(message: string): Promise<{ text: string; isError: boolean }> {
    const steps = parseFakeScript(message);
    this.abort = new AbortController();
    const signal = this.abort.signal;
    for (const step of steps) {
      if (signal.aborted) return { text: 'Interrupted.', isError: true };
      if (step.do === 'echo') {
        this.ev.onText?.(message.split(/\r?\n/).filter((l) => l.includes(step.match) && !/@fake/i.test(l)).join('\n') || '(none)');
        continue;
      }
      try {
        const failed = await this.step(step, signal);
        if (failed) return { text: failed, isError: true };
      } catch (e) {
        return { text: (e as Error).message, isError: true };
      }
    }
    if (signal.aborted) return { text: 'Interrupted.', isError: true };
    // A Worker's turn always ends in a report, so its task settles; the Dispatcher only says what its script says.
    // A silent turn says nothing, like one that ended to wait for background work.
    const silent = steps.some((s) => s.do === 'silent');
    const report = fakeReport(steps) || (this.cfg.createTask || silent ? '' : FAKE_DEFAULT_REPORT);
    if (report) this.ev.onText?.(report);
    return { text: report, isError: false };
  }

  /** Runs a step. Returns the error text when the step ends the turn in failure. */
  private async step(s: FakeStep, signal: AbortSignal): Promise<string | null> {
    const ask = this.cfg.canUseTool;
    const opts = { signal, suggestions: [], toolUseID: `fake-${Date.now().toString(36)}` } as unknown as Parameters<CanUseTool>[2];
    switch (s.do) {
      case 'say': this.ev.onText?.(s.text); return null;
      case 'tool': this.ev.onTool?.(s.name, s.summary); return null;
      case 'wait': await sleep(s.ms, signal); return null;
      case 'until': while (!signal.aborted && !fs.existsSync(s.file)) await sleep(50, signal); return null;
      case 'tokens': this.contextTokens = s.n; this.ev.onContext?.(s.n); return null;
      case 'silent': return null;
      case 'compact': {
        // As Claude Code compacts mid-turn: started, summarized to a quarter, then the task's record goes back in.
        const from = this.contextTokens;
        this.ev.onCompact?.({ phase: 'start', tokens: from });
        await sleep(FAKE_COMPACT_MS, signal);
        this.contextTokens = this.floor = Math.round(from / 4);
        this.ev.onContext?.(this.contextTokens);
        this.ev.onCompact?.({ phase: 'done', from, to: this.contextTokens });
        this.carried = this.cfg.carry?.() ?? null;
        return null;
      }
      case 'steps': this.cfg.steps?.({ kind: 'set', steps: s.steps }); return null;
      case 'step': this.cfg.steps?.({ kind: 'done', step: s.n }); return null;
      case 'permission': {
        const tool = s.tool ?? 'Bash';
        this.ev.onTool?.(tool, `$ ${s.command}`);
        const r = ask ? await ask(tool, s.description ? { command: s.command, description: s.description } : { command: s.command }, opts) : null;
        this.ev.onText?.(!r || r.behavior === 'allow' ? `Ran: ${s.command}` : `Not allowed: ${s.command}`);
        return null;
      }
      case 'asks': {
        this.cfg.decide?.({ question: s.question, questions: s.questions, needs_user: true });
        return null;
      }
      case 'suggest': this.cfg.suggest?.(s.replies); return null;
      case 'settle': this.cfg.settle?.(s.answered); return null;
      case 'recard': this.cfg.recard?.({ question: s.question, options: s.options }); return null;
      case 'ask': {
        if (this.cfg.decide) {
          const refs = s.options.flatMap((option, i) => (s.descriptions?.[i] ? [{ link: s.descriptions[i], option }] : []));
          this.cfg.decide({ question: s.question, options: s.options, recommended: s.recommended, needs_user: !!s.needsUser, ...(refs.length ? { refs } : {}), ...(s.deadline ? { deadline_minutes: s.deadline } : {}) });
          return null;
        }
        if (!ask) return null;
        const input = { questions: [{ question: s.question, header: 'Fake', multiSelect: false, options: s.options.map((label, i) => ({ label, description: s.descriptions?.[i] ?? '' })) }] };
        const r = await ask('AskUserQuestion', input, opts);
        const answers = r?.behavior === 'allow' ? (r.updatedInput as { answers?: Record<string, string> } | undefined)?.answers : null;
        this.ev.onText?.(`Answer: ${answers ? Object.values(answers).join(', ') : r?.behavior === 'deny' ? r.message : ''}`);
        return null;
      }
      case 'plan': {
        if (!ask) return null;
        const r = await ask('ExitPlanMode', { plan: s.plan }, opts);
        this.ev.onText?.(r?.behavior === 'deny' ? `Plan sent back: ${r.message}` : 'Plan approved.');
        return null;
      }
      case 'write': {
        const file = path.resolve(this.cfg.cwd, s.file);
        // The script stays inside its working folder, as a Worker's sandbox would keep it.
        if (path.relative(this.cfg.cwd, file).startsWith('..')) return `Outside the working folder: ${s.file}`;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, s.content.endsWith('\n') ? s.content : `${s.content}\n`);
        this.ev.onTool?.('Write', s.file);
        return null;
      }
      case 'commit': {
        this.ev.onTool?.('Bash', `$ git commit -m "${s.message}"`);
        await run('git', ['add', '-A'], { cwd: this.cfg.cwd });
        const r = await run('git', ['-c', 'user.name=Fake Agent', '-c', 'user.email=fake@example.invalid', 'commit', '-m', s.message], { cwd: this.cfg.cwd });
        return r.code === 0 ? null : `git commit failed: ${r.stderr.trim().split('\n')[0]}`;
      }
      case 'task': {
        if (!this.cfg.createTask) return null;
        const said = await this.cfg.createTask({ title: s.title, prompt: s.prompt || s.title, kind: s.repo ? 'code' : 'other', repo: s.repo ?? undefined, skills: s.skills, account: s.account, hold: s.hold, permission: s.permission, scope: s.scope, topic: s.topic });
        this.ev.onText?.(said);
        return null;
      }
      case 'fail': return s.message;
      case 'servers': {
        const names = Object.keys(this.cfg.servers?.()?.config ?? {}).sort();
        this.ev.onText?.(`Servers: ${names.join(', ') || 'none'}`);
        return null;
      }
      case 'mcp': {
        this.ev.onTool?.(s.tool, s.tool);
        const r = ask ? await ask(s.tool, {}, opts) : null;
        this.ev.onText?.(!r || r.behavior === 'allow' ? `Called: ${s.tool}` : `Not allowed: ${s.tool}`);
        return null;
      }
      case 'sleep': {
        this.ev.onTool?.('sleep_when_done', `sleep_when_done ${s.on ? 'on' : 'off'}`);
        this.ev.onText?.(this.cfg.sleep ? this.cfg.sleep(s.on) : 'No such tool.');
        return null;
      }
      case 'board':
        this.ev.onTool?.(s.tool, s.tool);
        this.ev.onText?.(this.cfg.board ? await this.cfg.board(s.tool, s.args) : 'No such tool.');
        return null;
      case 'bot': {
        const bot = this.cfg.bot;
        const r = !bot ? 'No such tool.' : s.tool === 'dry-run' ? await bot.dryRun(s.args) : bot.propose(s.args);
        this.ev.onText?.(`[${s.tool}] ${r}`);
        return null;
      }
      default: return null; // report steps: gathered at the end of the turn
    }
  }
}
