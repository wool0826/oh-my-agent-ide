/* eslint-disable @typescript-eslint/no-explicit-any -- the usage endpoint answers untyped JSON, read field by field. */
import { fakeMode } from './fake';
import { EventEmitter } from 'node:events';
import { loadSettings, saveSettings, encryptToken, decryptToken, type StoredAccount } from './settings';
import { log } from './log';
import { nowIso, uid } from './util';
import { t } from './i18n';
import { pinWait, type PinWait } from '../shared/accountPin';
import { accountWait, chooseAccount, clampUsageMins, isExhausted, limitEnd, limitEndsByReading, liveWindow, nextFreeAtFor, runsModel, type AccountWait, type UsageClock } from '../shared/usage';
import { allPaused, isOffId, isPaused, nextPauseEnd, pauseEnd, pauseFields, type AssignMode } from '../shared/accountPause';
import { readUnifiedHeaders } from '../shared/usageHeaders';
import { fallbackModel, isAccountWeek, limitFamily, modelBlocked, modelOnlyRejection, pruneModelLimits } from '../shared/modelLimit';
import { providerOf } from '../shared/models';
import { cachedModels, setOllamaRefresh } from './models';
import { leaveEarly, nearLimit } from '../shared/usageForecast';
import { addSample } from '../shared/usagePace';
import { MAX_ACCOUNTS, type AccountPlan, type AccountView, type Provider, type UsageWindow } from '../shared/types';
import { codexClient } from './codex/client';
import { limitWindows, type CodexRateLimits } from '../shared/codexEvents';
import { probeOllama } from './ollama';
import { holdMs, normalizeOllamaUrl, ollamaEnv, type OllamaFault } from '../shared/ollama';
import { cleanPermit, DEFAULT_PERMIT } from '../shared/ollamaPermit';

const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
/** The model of the one-token request that reads a token's usage headers: the cheapest one. */
const PROBE_MODEL = 'claude-haiku-5-5';

/** What one read of a token account came to. */
type Read = { ok: true; rejected?: boolean } | { ok: false; status: number; retryAfter?: string | null; probe?: boolean };

/**
 * A new reading came in: note when, and keep it as a sample for the recent pace (shared/usagePace.ts, T-0207). Samples
 * come only from the reads the app makes anyway, never from a read of their own.
 */
function stampUsage(a: StoredAccount) {
  const now = Date.now();
  a.usageUpdatedAt = new Date(now).toISOString();
  a.pace = [addSample(a.pace?.[0], a.fiveHour, now), addSample(a.pace?.[1], a.sevenDay, now)];
}

class Accounts extends EventEmitter {
  /** The rounds of reading usage, for the popover's foot. */
  clock: UsageClock = { checkedAt: null, nextAt: null, running: false };
  private timer: NodeJS.Timeout | null = null;
  private round: Promise<void> | null = null;
  /** When each account's limit mark was set in this run of the app (ms); a reading must come well after it (T-0382). */
  private markedAt = new Map<string, number>();
  /** Turns an account paused for an hour back on when the hour ends. */
  private pauseTimer: NodeJS.Timeout | null = null;

  list(): StoredAccount[] {
    return loadSettings().accounts;
  }

  get(id: string | null) {
    return this.list().find((a) => a.id === id) ?? null;
  }

  views(): AccountView[] {
    return this.list().map((a) => ({
      id: a.id, label: a.label, kind: a.kind, plan: a.plan, provider: a.provider, planLabel: a.planLabel ?? null, windowMins: a.windowMins ?? null,
      fiveHour: liveWindow(a.fiveHour), sevenDay: liveWindow(a.sevenDay),
      usageUpdatedAt: a.usageUpdatedAt, usageSource: a.usageSource, pace: a.pace ?? null, usageBackoffUntil: a.usageBackoffUntil ?? null,
      limited: this.isLimited(a), limitedUntil: this.isLimited(a) ? a.limitedUntil : null, lastError: a.lastError,
      paused: isPaused(a), pausedUntil: pauseEnd(a) !== null ? a.pausedUntil : null,
      ...(a.provider === 'ollama' ? { ollama: a.ollama ?? null, ollamaPermit: a.ollamaPermit ?? DEFAULT_PERMIT } : {}),
    }));
  }

  add(label: string, kind: 'token' | 'login', token: string, plan: AccountPlan = 'team') {
    const s = loadSettings();
    if (s.accounts.length >= MAX_ACCOUNTS) throw new Error(t('acc.err.max', { n: MAX_ACCOUNTS }));
    if (kind === 'login' && s.accounts.some((a) => a.kind === 'login' && a.provider === 'claude')) throw new Error(t('acc.err.oneLogin'));
    const tok = token.trim();
    if (kind === 'token' && !/^sk-ant-/.test(tok)) throw new Error(t('acc.err.token'));
    const acc: StoredAccount = {
      id: uid(), label: label.trim() || t('acc.defaultName', { n: s.accounts.length + 1 }), kind, plan, provider: 'claude',
      tokenEnc: kind === 'token' ? encryptToken(tok) : '',
      fiveHour: { utilization: null, resetsAt: null }, sevenDay: { utilization: null, resetsAt: null },
      usageUpdatedAt: null, usageSource: null, limitedUntil: null, lastAssignedAt: null, lastError: null, usageBackoffUntil: null,
      paused: false, pausedUntil: null,
    };
    s.accounts.push(acc);
    saveSettings();
    this.emit('changed');
    // As a round, so an account added while one runs is not read twice.
    void this.refreshAll();
    return acc.id;
  }

  /**
   * Register this PC's Codex sign-in (a ChatGPT account). The app holds no token for it: Codex keeps the sign-in,
   * and the user signs in with `codex login`. One such account, since Codex has one sign-in.
   */
  async addChatgpt(label: string) {
    const s = loadSettings();
    if (s.accounts.length >= MAX_ACCOUNTS) throw new Error(t('acc.err.max', { n: MAX_ACCOUNTS }));
    if (s.accounts.some((a) => a.provider === 'chatgpt')) throw new Error(t('acc.err.oneChatgpt'));
    let signedIn: boolean;
    try {
      const r = await codexClient().request<{ account: unknown | null }>('account/read', { refreshToken: false }, 30_000);
      signedIn = !!r?.account;
    } catch (e) {
      log.warn('codex account', (e as Error).message);
      throw new Error(t('acc.err.codexMissing'), { cause: e });
    }
    if (!signedIn) throw new Error(t('acc.err.codexLogin'));
    const acc: StoredAccount = {
      id: uid(), label: label.trim() || 'ChatGPT', kind: 'login', plan: 'team', provider: 'chatgpt', planLabel: null, windowMins: null, tokenEnc: '',
      fiveHour: { utilization: null, resetsAt: null }, sevenDay: { utilization: null, resetsAt: null },
      usageUpdatedAt: null, usageSource: null, limitedUntil: null, lastAssignedAt: null, lastError: null, usageBackoffUntil: null,
      paused: false, pausedUntil: null,
    };
    s.accounts.push(acc);
    saveSettings();
    this.emit('changed');
    void this.refreshCodex();
    return acc.id;
  }

  /**
   * Register an Ollama server (T-0365) after checking it: it must answer and offer a model that can call tools. The
   * API key (ollama.com, or a server behind one) is optional and kept encrypted. Several servers can be registered.
   */
  async addOllama(label: string, url: string, key: string) {
    const s = loadSettings();
    if (s.accounts.length >= MAX_ACCOUNTS) throw new Error(t('acc.err.max', { n: MAX_ACCOUNTS }));
    const norm = normalizeOllamaUrl(url);
    if (norm && s.accounts.some((a) => a.provider === 'ollama' && a.ollama?.url === norm)) throw new Error(t('acc.err.ollamaDup'));
    const server = await this.checkOllama(url, key);
    const n = s.accounts.filter((a) => a.provider === 'ollama').length;
    const acc: StoredAccount = {
      id: uid(), label: label.trim() || `Ollama${n ? ` ${n + 1}` : ''}`,
      kind: 'login', plan: 'team', provider: 'ollama', tokenEnc: key.trim() ? encryptToken(key.trim()) : '', ollama: server,
      fiveHour: { utilization: null, resetsAt: null }, sevenDay: { utilization: null, resetsAt: null },
      usageUpdatedAt: null, usageSource: null, limitedUntil: null, lastAssignedAt: null, lastError: null, usageBackoffUntil: null,
      paused: false, pausedUntil: null,
    };
    s.accounts.push(acc);
    saveSettings();
    this.emit('changed');
    return acc.id;
  }

  /**
   * Check an Ollama server by address (the add form) or by account (`id`, with its saved key): its version, model count
   * and the context of a model loaded now. A failure throws the reason; an account keeps it as its error.
   */
  async testOllama(target: { id: string } | { url: string; key: string }) {
    const a = 'id' in target ? this.get(target.id) : null;
    if ('id' in target && (!a || a.provider !== 'ollama' || !a.ollama)) throw new Error(t('acc.err.ollamaGone'));
    const url = a ? a.ollama!.url : (target as { url: string }).url;
    const key = a ? (a.tokenEnc ? decryptToken(a.tokenEnc) : '') : (target as { key: string }).key;
    const norm = normalizeOllamaUrl(url);
    if (!norm) throw new Error(t('acc.err.ollamaUrl'));
    const r = await probeOllama(norm, key.trim());
    if (a) this.applyOllama(a, r.ok ? { server: r.server } : { fault: r.fault });
    if (!r.ok) throw new Error(ollamaFaultText(r.fault, norm));
    return { url: norm, version: r.server.version, models: r.server.models.length, ctxNow: r.ctxNow };
  }

  private async checkOllama(url: string, key: string) {
    const norm = normalizeOllamaUrl(url);
    if (!norm) throw new Error(t('acc.err.ollamaUrl'));
    const r = await probeOllama(norm, key.trim());
    if (!r.ok) throw new Error(ollamaFaultText(r.fault, norm));
    if (!r.server.models.length) throw new Error(t('acc.err.ollamaNoModel'));
    return r.server;
  }

  /** What the last check of an Ollama account found: the server's models, or why it failed (kept as the account's error). */
  private applyOllama(a: StoredAccount, r: { server: NonNullable<StoredAccount['ollama']> } | { fault: OllamaFault }) {
    const before = JSON.stringify([a.ollama?.models, a.ollama?.version, a.lastError]);
    if ('server' in r) { a.ollama = r.server; a.lastError = null; } else a.lastError = ollamaFaultText(r.fault, a.ollama?.url ?? '');
    // Every check stamps the time; the file is written and the window told only when something else changed.
    if (JSON.stringify([a.ollama?.models, a.ollama?.version, a.lastError]) === before) return;
    saveSettings();
    this.emit('changed');
  }

  /** Read every Ollama server's models again when the last check is older than `maxAgeMs`. */
  async refreshOllama(maxAgeMs = 0) {
    const due = this.list().filter((a) => a.provider === 'ollama' && a.ollama && (!a.ollama.checkedAt || Date.now() - Date.parse(a.ollama.checkedAt) >= maxAgeMs));
    await Promise.all(due.map(async (a) => {
      const r = await probeOllama(a.ollama!.url, a.tokenEnc ? decryptToken(a.tokenEnc) : '');
      this.applyOllama(a, r.ok ? { server: r.server } : { fault: r.fault });
    }));
  }

  /**
   * A turn on an Ollama server failed for a reason about the server: keep it as the account's error, and hold the
   * account for a while when the server said to wait (429) or was overloaded (502, 503), so work goes elsewhere or waits.
   */
  ollamaFailed(id: string | null, fault: OllamaFault) {
    const a = this.get(id);
    if (!a || a.provider !== 'ollama') return;
    if (fault === 'limit' || fault === 'busy') this.markLimited(a.id, Date.now() + holdMs(fault));
    this.applyOllama(a, { fault });
  }

  /** The ChatGPT account, if one is registered. */
  chatgpt() {
    return this.list().find((a) => a.provider === 'chatgpt') ?? null;
  }

  /**
   * What Codex reports about the ChatGPT account's usage. A plan has one or two windows: the shorter one goes
   * where a Claude account has its 5-hour window, the longer (or only) one where it has the 7-day window.
   */
  applyCodex(rl: CodexRateLimits | null, readAt = Date.now()) {
    const a = this.chatgpt();
    if (!a || !rl) return;
    const wins = limitWindows(rl);
    const long = wins.length ? wins[wins.length - 1] : null;
    const short = wins.length > 1 ? wins[0] : null;
    a.fiveHour = short ? { utilization: short.utilization, resetsAt: short.resetsAt } : { utilization: null, resetsAt: null };
    a.sevenDay = long ? { utilization: long.utilization, resetsAt: long.resetsAt } : { utilization: null, resetsAt: null };
    a.windowMins = [short?.minutes ?? null, long?.minutes ?? null];
    a.planLabel = rl.planType ?? a.planLabel ?? null;
    stampUsage(a);
    a.usageSource = 'endpoint';
    a.lastError = null;
    if (rl.rateLimitReachedType) {
      const full = wins.filter((w) => w.utilization >= 95 && w.resetsAt).map((w) => Date.parse(w.resetsAt!));
      this.markLimited(a.id, full.length ? Math.max(...full) : undefined);
    }
    const freed = !rl.rateLimitReachedType && this.clearIfRoom(a, readAt);
    saveSettings();
    this.emit('changed');
    if (freed) this.emit('resumed');
  }

  /** Read the ChatGPT account's usage from Codex. Starts the Codex process if it is not running. */
  async refreshCodex() {
    if (fakeMode()) return;
    const a = this.chatgpt();
    if (!a) return;
    try {
      const readAt = Date.now();
      const r = await codexClient().request<{ rateLimits: CodexRateLimits | null }>('account/rateLimits/read', undefined, 30_000);
      this.applyCodex(r?.rateLimits ?? null, readAt);
    } catch (e) {
      a.lastError = t('acc.err.usage', { msg: (e as Error).message });
      log.warn('codex usage', (e as Error).message);
      saveSettings();
      this.emit('changed');
    }
  }

  /** Names of accounts removed since the app started, for the line that says a Worker moved off one. */
  private removed = new Map<string, string>();

  /** Take an account off the list. The Workers at work on it move to another, as when it is switched off (T-0604). */
  remove(id: string) {
    const s = loadSettings();
    const a = this.get(id);
    if (!a) return;
    const was = isPaused(a);
    this.removed.set(id, a.label);
    s.accounts = s.accounts.filter((x) => x.id !== id);
    saveSettings();
    this.armPause();
    this.emit('changed');
    if (!was) this.emit('switchedOff', id);
  }

  rename(id: string, label: string) {
    const a = this.get(id);
    if (!a) return;
    a.label = label.trim() || a.label;
    saveSettings();
    this.emit('changed');
  }

  /**
   * Switch an account on, off for an hour, or off. Switched off, the Workers at work on it move to another account
   * ('switchedOff', T-0334); switched on, work that waited for an account is tried again ('resumed').
   */
  setAssign(id: string, mode: AssignMode) {
    const a = this.get(id);
    if (!a) return;
    const was = isPaused(a);
    Object.assign(a, pauseFields(mode));
    log.info('account switch', a.label, mode);
    saveSettings();
    this.armPause();
    this.emit('changed');
    if (was && mode === 'on') this.emit('resumed');
    if (!was && mode !== 'on') this.emit('switchedOff', id);
  }

  /** Every account is switched off ("Turn all on" in Settings). */
  allPaused() {
    return allPaused(this.list());
  }

  /** Switch every account on. */
  resumeAll() {
    const off = this.list().filter((a) => isPaused(a));
    if (!off.length) return;
    for (const a of off) Object.assign(a, pauseFields('on'));
    saveSettings();
    this.armPause();
    this.emit('changed');
    this.emit('resumed');
  }

  /** Set the timer for the first hour's pause to end; then that account is on again. */
  armPause() {
    if (this.pauseTimer) clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    const at = nextPauseEnd(this.list());
    if (at === null) return;
    this.pauseTimer = setTimeout(() => {
      this.pauseTimer = null;
      const now = Date.now();
      const ended = this.list().filter((a) => a.paused && a.pausedUntil && !isPaused(a, now));
      for (const a of ended) Object.assign(a, pauseFields('on'));
      if (ended.length) {
        // A failed write is not thrown from the timer: the pause ends in memory and the next save writes it.
        try { saveSettings(); } catch (e) { log.error('settings not written', (e as Error).message); }
        this.emit('changed');
        this.emit('resumed');
      }
      this.armPause();
    }, Math.min(2 ** 31 - 1, Math.max(1_000, at - Date.now() + 1_000)));
    this.pauseTimer.unref();
  }

  /** What an Ollama account's sessions run without a card (T-0403); live sessions read it at their next call. */
  setPermit(id: string, permit: unknown) {
    const a = this.get(id);
    const p = cleanPermit(permit);
    if (!a || a.provider !== 'ollama' || !p) return;
    a.ollamaPermit = p;
    log.info('ollama permission', a.label, p);
    saveSettings();
    this.emit('changed');
  }

  setPlan(id: string, plan: AccountPlan) {
    const a = this.get(id);
    if (!a) return;
    a.plan = plan;
    saveSettings();
    this.emit('changed');
  }

  /**
   * Environment for a Claude Code process. Login accounts use the existing login as is; an Ollama account points
   * Claude Code at its server for `model` (shared/ollama.ts).
   */
  env(id: string | null, model?: string): NodeJS.ProcessEnv {
    // Launched from a Claude Code terminal, that session's variables leak in. Strip them so child sessions don't think they are nested.
    const env: NodeJS.ProcessEnv = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (k === 'CLAUDE_CONFIG_DIR' || k === 'ANTHROPIC_BASE_URL') { env[k] = v; continue; }
      if (/^(CLAUDECODE|CLAUDE_|AI_AGENT$|MCP_CONNECTION|MCP_SERVER_CONNECTION|BAGGAGE$|ANTHROPIC_API_KEY$|ANTHROPIC_AUTH_TOKEN$)/.test(k)) continue;
      env[k] = v;
    }
    env.CLAUDE_AGENT_SDK_CLIENT_APP = 'oh-my-agent-ide/0.6.2';
    const a = this.get(id);
    if (a?.provider === 'ollama' && a.ollama) {
      const m = model ?? a.ollama.models[0]?.id ?? '';
      return { ...env, ...ollamaEnv(a.ollama.url, a.tokenEnc ? decryptToken(a.tokenEnc) : '', m) };
    }
    if (a?.kind === 'token') env.CLAUDE_CODE_OAUTH_TOKEN = decryptToken(a.tokenEnc);
    return env;
  }

  /** Only an account a usage limit actually rejected is limited, until that limit resets. High usage alone is not. */
  isLimited(a: StoredAccount) {
    return isExhausted(a);
  }

  /** The account exists, no limit is holding it (nor `model`'s own), and it is not switched off. */
  isFree(id: string | null, model?: string | null) {
    const a = this.get(id);
    return !!a && !this.isLimited(a) && !isPaused(a) && !modelBlocked(a.modelLimits, model) && runsModel(a, model);
  }

  /**
   * Pick an account for a new session: the lowest usage among accounts no limit is holding, however high;
   * within 5 points, the one assigned longest ago. `exclude` is the account that just hit its limit.
   * Accounts switched off in Settings are skipped, and with `model` those where that model's own limit holds.
   * Null when none is left (or there are none).
   */
  pick(exclude?: string | null, provider: Provider = 'claude', model?: string | null): StoredAccount | null {
    // With "Switch accounts before the limit" on, an account past the warning threshold is the last choice.
    const s = loadSettings(), now = Date.now(), all = this.list();
    const under = s.usageSwitch ? all.filter((a) => !nearLimit(a, s.usageWarnAt, now)) : all;
    const chosen = chooseAccount(under, now, exclude, provider, model) ?? chooseAccount(all, now, exclude, provider, model);
    if (!chosen) return null;
    chosen.lastAssignedAt = nowIso();
    saveSettings();
    return chosen;
  }

  /** With "Switch accounts before the limit" on: the account is past the warning threshold and another is under it (T-0180). */
  leaveEarly(id: string | null, provider: Provider = 'claude') {
    const s = loadSettings();
    return s.usageSwitch && leaveEarly(this.list(), id, s.usageWarnAt, provider);
  }

  /** An account (other than `exclude`) could carry a new session of this provider now (pick would find one), without picking it. */
  hasFree(provider: Provider = 'claude', exclude: string | null = null, model?: string | null) {
    return !!chooseAccount(this.list(), Date.now(), exclude, provider, model);
  }

  /**
   * The model to run: `model` while an account has room for it; while its own weekly limit holds it on every free
   * account, the first of the app's other models of the same provider that one has room for (T-0310).
   */
  modelFor(model: string): string {
    const models = cachedModels().models;
    const provider = providerOf(model, models);
    const s = loadSettings();
    const candidates = [s.workerModel, s.dispatcherModel, s.designModel].filter((m) => providerOf(m, models) === provider);
    const now = Date.now();
    // Only a model's own limit makes a fallback: with every account held, no other model runs either.
    const blocked = (m: string) => this.hasFree(provider, null) && !chooseAccount(this.list(), now, null, provider, m);
    return fallbackModel(model, candidates, blocked);
  }

  /** A model's own weekly limit rejected this account: that model family is skipped here until it ends. */
  holdModel(id: string | null, family: string, resetsAtMs?: number) {
    const a = this.get(id);
    if (!a) return;
    const now = Date.now();
    const end = resetsAtMs && resetsAtMs > now ? resetsAtMs : now + 30 * 60_000;
    const limits = pruneModelLimits(a.modelLimits, now);
    if (!resetsAtMs && limits[family]) return;
    limits[family] = new Date(end).toISOString();
    a.modelLimits = limits;
    log.info('model limit', a.label, family, 'until', limits[family]);
    saveSettings();
    this.emit('changed');
  }

  /**
   * Why the account a task is pinned to cannot take it now (shared/accountPin.ts), `gone` when it was removed; null
   * when it can.
   */
  pinWait(id: string, model?: string | null): PinWait | { kind: 'gone' } | null {
    const a = this.get(id);
    return a ? pinWait(a, model) : { kind: 'gone' };
  }

  /** The account's name, a removed one's too; its id when the app does not know it. */
  labelOf(id: string | null) {
    return this.get(id)?.label ?? this.removed.get(id ?? '') ?? id ?? '';
  }

  /** The account is switched off in Settings now, or no longer there. */
  isPausedId(id: string | null) {
    return isOffId(this.list(), id);
  }

  /** No account can start anything now: each is at its limit, paused or switched off (none at all is not this). */
  allLimited() {
    return accountWait(this.list()) !== null;
  }

  /** Why nothing of this provider can start now (a limit, an hour's pause, every account off); null when one is free. */
  wait(provider?: Provider): AccountWait | null {
    return accountWait(this.list(), provider);
  }

  /**
   * When every account of `provider` is held by a limit: when the first one resets (ms). Otherwise null.
   * Without a provider: the first reset among providers that are fully held.
   */
  nextFreeAt(provider?: Provider) {
    return nextFreeAtFor(this.list(), provider);
  }

  /**
   * A usage limit rejected this account. It is skipped until the limit resets (see limitEnd). With `model`: a
   * rejection that was only that model's own weekly limit (shared/modelLimit.ts) holds the model, not the account.
   */
  markLimited(id: string | null, resetsAtMs?: number, model?: string | null) {
    const a = this.get(id);
    if (!a) return;
    if (model && modelOnlyRejection(a, model)) {
      log.info('usage limit', a.label, "is the model's own", model);
      return;
    }
    let end = limitEnd(a, Date.now(), resetsAtMs);
    // A report without its own reset time never shortens one that had it (the rejection event comes first).
    if (!resetsAtMs && a.limitedUntil) end = Math.max(end, Date.parse(a.limitedUntil));
    a.limitedUntil = new Date(end).toISOString();
    this.markedAt.set(a.id, Date.now());
    log.info('usage limit', a.label, 'until', a.limitedUntil);
    saveSettings();
    this.emit('changed');
  }

  /**
   * Usage was just read (T-0382), the reading begun at `readAt`. When it shows room well after the mark was set
   * (shared/usage.ts limitEndsByReading), the limit mark ends now: the real usage decides, not the mark, so a reset
   * ticket frees the account at once. True when it ended; the caller then emits 'resumed' so the waiting work goes on.
   */
  private clearIfRoom(a: StoredAccount, readAt = Date.now()) {
    if (!limitEndsByReading(a, this.markedAt.get(a.id) ?? null, readAt)) return false;
    a.limitedUntil = null;
    this.markedAt.delete(a.id);
    log.info('usage limit cleared by a fresh reading', a.label);
    return true;
  }

  /** Apply a rate_limit_event from the SDK. */
  applyEvent(id: string | null, info: { status?: string; rateLimitType?: string; utilization?: number; resetsAt?: number }) {
    const a = this.get(id);
    if (!a) return;
    const pct = typeof info.utilization === 'number' ? (info.utilization <= 1 ? info.utilization * 100 : info.utilization) : null;
    const resets = info.resetsAt ? new Date(info.resetsAt > 1e12 ? info.resetsAt : info.resetsAt * 1000).toISOString() : null;
    // A model's own weekly limit (seven_day_fable, seven_day_opus, ...) is not the account's 7-day window (T-0310).
    const family = limitFamily(info.rateLimitType);
    const win: UsageWindow | null = info.rateLimitType === 'five_hour' ? a.fiveHour : isAccountWeek(info.rateLimitType) ? a.sevenDay : null;
    if (win && pct !== null) {
      win.utilization = Math.round(pct);
      if (resets) win.resetsAt = resets;
      stampUsage(a);
      if (a.usageSource !== 'endpoint' && a.usageSource !== 'probe') a.usageSource = 'events';
    }
    const resetsMs = info.resetsAt ? (info.resetsAt > 1e12 ? info.resetsAt : info.resetsAt * 1000) : undefined;
    if (info.status === 'rejected' && family) this.holdModel(a.id, family, resetsMs);
    else if (info.status === 'rejected') this.markLimited(a.id, resetsMs);
    saveSettings();
    this.emit('changed');
  }

  /** Apply plan usage (5h, 7d) reported by a session. Fills accounts that can't use the endpoint. */
  applyUsage(id: string | null, rl: { five_hour?: { utilization: number | null; resets_at: string | null } | null; seven_day?: { utilization: number | null; resets_at: string | null } | null }) {
    const a = this.get(id);
    if (!a) return;
    const w = (x: any): UsageWindow | null => (x && typeof x.utilization === 'number' ? { utilization: Math.round(x.utilization), resetsAt: x.resets_at ?? null } : null);
    const f = w(rl.five_hour);
    const s = w(rl.seven_day);
    if (!f && !s) return;
    if (f) a.fiveHour = f;
    if (s) a.sevenDay = s;
    stampUsage(a);
    if (a.kind !== 'token' || (a.usageSource !== 'endpoint' && a.usageSource !== 'probe')) a.usageSource = 'events';
    const freed = this.clearIfRoom(a);
    saveSettings();
    this.emit('changed');
    if (freed) this.emit('resumed');
  }

  /**
   * Read 5h/7d usage for token accounts: from the usage endpoint Claude Code uses, or, for a token the endpoint
   * refuses (an inference-only setup token), from the headers of a one-token request. The account remembers which.
   */
  async refresh(id?: string) {
    if (fakeMode()) return;
    let freed = false;
    for (const a of this.list()) {
      if (id && a.id !== id) continue;
      if (a.kind !== 'token' || a.provider !== 'claude') continue;
      if (a.usageBackoffUntil && Date.parse(a.usageBackoffUntil) > Date.now()) continue;
      const readAt = Date.now();
      try {
        let r = a.usageProbe ? await this.probe(a) : await this.readEndpoint(a);
        if (!r.ok && !a.usageProbe && (r.status === 401 || r.status === 403)) {
          r = await this.probe(a);
          if (r.ok) a.usageProbe = true;
        }
        if (r.ok) {
          a.lastError = null;
          if (!r.rejected && this.clearIfRoom(a, readAt)) freed = true;
          continue;
        }
        // A probe that failed sends the next round to the endpoint again: the token may have been given its scope.
        if (r.probe && r.status !== 429) a.usageProbe = false;
        if (r.status === 429) {
          // The server's own request limit, not the account's usage limit.
          // Keep the last values and back off (Retry-After, else 15 minutes).
          const ra = Number(r.retryAfter);
          const wait = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 15 * 60_000;
          a.usageBackoffUntil = new Date(Date.now() + wait).toISOString();
          a.lastError = null;
          log.info('usage 429', a.label, `retry in ${Math.round(wait / 60000)} min`);
          continue;
        }
        a.lastError = r.status === 401 || r.status === 403
          ? t('acc.err.usageScope')
          : r.probe
            // The model request itself failed (an unknown model, or an answer without the usage headers).
            ? t('acc.err.usageProbe', { msg: r.status ? String(r.status) : t('acc.err.noHeaders') })
            : t('acc.err.usage', { msg: String(r.status) });
      } catch (e) {
        a.lastError = t('acc.err.usage', { msg: (e as Error).message });
        log.warn('usage refresh', a.label, (e as Error).message);
      }
    }
    saveSettings();
    this.emit('changed');
    if (freed) this.emit('resumed');
  }

  private async readEndpoint(a: StoredAccount): Promise<Read> {
    const res = await fetch(USAGE_URL, {
      headers: {
        Authorization: `Bearer ${decryptToken(a.tokenEnc)}`,
        'anthropic-beta': 'oauth-2025-04-20',
        'Content-Type': 'application/json',
      },
    });
    if (!res.ok) return { ok: false, status: res.status, retryAfter: res.headers.get('retry-after') };
    const j: any = await res.json();
    const w = (x: any): UsageWindow => ({ utilization: typeof x?.utilization === 'number' ? Math.round(x.utilization) : null, resetsAt: x?.resets_at ?? null });
    a.fiveHour = w(j.five_hour);
    a.sevenDay = w(j.seven_day);
    stampUsage(a);
    a.usageSource = 'endpoint';
    return { ok: true };
  }

  /**
   * A one-token request to the cheapest model, sent as Claude Code (an OAuth token serves Claude Code only), for the
   * usage headers on its answer. A refusal by a usage limit carries them too: then the account is limited.
   */
  private async probe(a: StoredAccount): Promise<Read> {
    const res = await fetch(MESSAGES_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${decryptToken(a.tokenEnc)}`,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'oauth-2025-04-20',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: PROBE_MODEL,
        max_tokens: 1,
        system: "You are Claude Code, Anthropic's official CLI for Claude.",
        messages: [{ role: 'user', content: '.' }],
      }),
    });
    // The answer itself is not needed.
    void res.body?.cancel().catch(() => {});
    const u = readUnifiedHeaders((n) => res.headers.get(n));
    if (!u || (!u.fiveHour && !u.sevenDay && !u.rejected)) return { ok: false, status: res.ok ? 0 : res.status, retryAfter: res.headers.get('retry-after'), probe: true };
    if (u.fiveHour) a.fiveHour = u.fiveHour;
    if (u.sevenDay) a.sevenDay = u.sevenDay;
    stampUsage(a);
    a.usageSource = 'probe';
    if (u.rejected) this.markLimited(a.id, u.rejectedUntil ?? undefined);
    return { ok: true, rejected: !!u.rejected };
  }

  /**
   * One round: every token account and the ChatGPT account. A round asked for while one runs joins it. Afterwards
   * the next round is set from now, so a refresh by hand also moves the next one.
   */
  refreshAll(): Promise<void> {
    if (this.round) return this.round;
    this.clock.running = true;
    this.emit('changed');
    this.round = (async () => {
      try {
        // Ollama servers at most every 10 minutes: their model lists rarely change, and a failed turn reads them anyway.
        await Promise.all([this.refresh(), this.refreshCodex(), fakeMode() ? null : this.refreshOllama(10 * 60_000)]);
      } finally {
        this.clock.checkedAt = nowIso();
        this.clock.running = false;
        this.round = null;
        this.arm();
        this.emit('changed');
      }
    })();
    return this.round;
  }

  /** Set the next round from the interval in Settings; none when it is "only by hand". */
  arm() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const mins = clampUsageMins(loadSettings().usageRefreshMins);
    this.clock.nextAt = mins ? new Date(Date.now() + mins * 60_000).toISOString() : null;
    if (mins) {
      this.timer = setTimeout(() => { void this.refreshAll(); }, mins * 60_000);
      this.timer.unref();
    }
  }

  startPolling() {
    this.armPause();
    // Fake agents: no usage to read and no Codex CLI to start; a round only moves the clock.
    if (!fakeMode()) codexClient().on('rateLimits', (rl: CodexRateLimits | null) => this.applyCodex(rl));
    void this.refreshAll();
  }
}

/** Why an Ollama server failed, for the user. */
export function ollamaFaultText(fault: OllamaFault, url: string) {
  return t(`acc.err.ollama.${fault}`, { url });
}

export const accounts = new Accounts();
setOllamaRefresh((maxAgeMs) => accounts.refreshOllama(maxAgeMs));
