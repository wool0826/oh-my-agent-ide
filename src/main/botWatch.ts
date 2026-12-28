import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { safeStorage } from 'electron';
import { store } from './store';
import { paths } from './paths';
import { log } from './log';
import { t } from './i18n';
import { findPwsh } from './shell';
import { ghEnv } from './repos';
import { botMemory } from './memory';
import { missingClis, runScript, stopScripts, type ScriptRun } from './botRunner';
import { callTool, listServer } from './botMcp';
import { botNote } from '../shared/bots';
import {
  AT_ONCE, EVERY_MIN, FAILS_ERROR, analysisGate, analysisPrompt, checkManifest, countAnalysis, dueWatches, flagged, lineDiff, nextWatchRun, normalizeOutput,
  missingSecrets, runAfterSetup, runtimeCommand, scriptEnv, scrubSecrets, shouldAnalyze, trimRuns, watchNote, type BotManifest, type WatchRun,
} from '../shared/botWatch';
import { diffCount, fileDiff } from '../shared/botBuild';
import {
  MCP_SERVER_NAME, MCP_TOOL_NAME, mcpToolNames, resolveServer, sameEndpoint, serverSecrets, serverTools, sessionName, toolAllowed,
  type AllowedTools, type McpSeen, type ResolvedServer,
} from '../shared/botMcp';
import { isRunAt, outStamp, prunedOut, rollbackError, type RunOutput, type ScriptError, type ScriptView } from '../shared/botRuns';
import { writeLines } from './stateFiles';
import type { Bot, BotWatch } from '../shared/types';

/** What a watch hands its findings to: an analysis task it makes (its id back), or the Dispatcher as the bot's run. */
export interface WatchHooks {
  analyze(bot: Bot, a: { title: string; prompt: string; model: string }): Promise<string | null>;
  send(bot: Bot, text: string, note: string): void;
}

/** A package's files in the order they are hashed, with its manifest. */
interface Package { files: [string, Buffer][]; manifest: BotManifest; guide: string }

/** A draft's one run for its builder (trial). `changed`/`analyze`: against the bot's last output; null with none to compare. */
export interface TrialRun {
  exit: number | null; timedOut: boolean; ms: number; bytes: number; truncated: boolean; spawnError: string | null;
  stdout: string; stderr: string; json: boolean; missing: string[]; changed: boolean | null; analyze: boolean | null;
  /** Required programs not on the PATH (T-0340): the draft still runs, so its builder sees how the script fails. */
  cli: string[];
}

/** Characters of a run's output the window gets. */
const OUTPUT_SHOW = 64_000;

/** Characters of a trial's output its builder sees. */
const TRIAL_SHOW = 8000;

const MANIFEST = 'bot.json';
const GUIDE = 'analyze.md';
const VERSIONS_KEEP = 10;
const OUT_KEEP = 40;
const APPROVED = 'versions.json';

const sha256 = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest('hex');

/** A package folder's manifest, script and guide, or why it cannot be one. */
function readPackage(dir: string): Package | { error: string } {
  let json: Buffer;
  try { json = fs.readFileSync(path.join(dir, MANIFEST)); } catch { return { error: `${MANIFEST}: missing` }; }
  let raw: unknown;
  try { raw = JSON.parse(json.toString('utf8').replace(/^\uFEFF/, '')); } catch (e) { return { error: `${MANIFEST}: ${(e as Error).message}` }; }
  const m = checkManifest(raw);
  if ('error' in m) return m;
  const files: [string, Buffer][] = [[MANIFEST, json]];
  // A watch whose source is an MCP tool has no script: what it calls is in bot.json (T-0344).
  if (!m.manifest.mcp) {
    try { files.push([m.manifest.script, fs.readFileSync(path.join(dir, m.manifest.script))]); } catch { return { error: `script: ${m.manifest.script} is missing` }; }
  }
  let guide = Buffer.alloc(0);
  try { guide = fs.readFileSync(path.join(dir, GUIDE)); } catch { /* the guide is optional */ }
  files.push([GUIDE, guide]);
  return { files, manifest: m.manifest, guide: guide.toString('utf8') };
}

/**
 * One hash over every file in a version folder, by its path and contents: a file changed, added (one the script could
 * load) or taken away changes it, and so does renaming or moving content between files.
 */
function folderDigest(dir: string): string {
  const files: string[] = [];
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else files.push(r);
    }
  };
  walk('');
  const h = crypto.createHash('sha256');
  for (const r of files.sort()) {
    const body = fs.readFileSync(path.join(dir, r));
    h.update(`${r}\0${body.length}\0`).update(body).update('\0');
  }
  return h.digest('hex');
}

/** Only the GitHub host of the bot's repository passes to a script that asks for GitHub; gh finds its own login. */
export function ghVars(b?: Pick<Bot, 'repo'>): Record<string, string> {
  const host = ghEnv(b ? store.repo(b.repo) : null).GH_HOST;
  return host ? { GH_HOST: host } : {};
}

const readText = (f: string) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };

/**
 * Bot script watches (T-0312, shared/botWatch.ts). Each bot with a watch runs the script of its approved package
 * (bots/<name>/v<N> in the IDE home) every few minutes, only while its files hash to what was approved. The output is
 * compared with what the last analysis saw; a change, within the day's limit and the cooldown, becomes an analysis
 * task (or a Dispatcher run). Every run is a line of bots/<name>/runs.jsonl. Secret values live encrypted in
 * data/bot-secrets.json, never in the state the window gets.
 */
class BotWatches {
  private timer: NodeJS.Timeout | null = null;
  private running = new Set<string>();
  /** Dry runs going on now; they take a slot of AT_ONCE as timer runs do. */
  private trials = 0;
  /** Removed bots whose run was still going: their folder is set aside when it ends (forget). */
  private retired = new Map<string, string>();
  private hooks: WatchHooks | null = null;
  /** Listing a bot's MCP servers now (refreshMcp): a second Refresh waits for the same one. */
  private listing = new Map<string, Promise<void>>();

  root() { return path.join(paths().home, 'bots'); }
  private dir(name: string) { return path.join(this.root(), name); }
  private verDir(name: string, v: number) { return path.join(this.dir(name), `v${v}`); }
  private secretsFile() { return path.join(paths().data, 'bot-secrets.json'); }

  start(hooks: WatchHooks) {
    this.hooks = hooks;
    // Which secrets have no value, as the window shows it (T-0339); a value kept or lost since is read now.
    for (const b of store.data.bots ?? []) this.syncSetup(b);
    this.timer ??= setInterval(() => this.tick(), 30_000);
    setTimeout(() => this.tick(), 8_000);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    stopScripts();
  }

  /** Starts each watch that is due in the free slots (shared/botWatch.ts dueWatches). */
  tick(now = new Date()) {
    // A program installed meanwhile: its bot runs again with nothing pressed (T-0647).
    for (const b of store.data.bots ?? []) if (b.watch?.noCli?.length) this.syncSetup(b);
    for (const id of dueWatches(store.data.bots ?? [], now, this.running, this.free())) void this.run(id, now);
  }

  /** Script slots free now, of AT_ONCE over timer runs, Run now and dry runs (T-0321). */
  private free(): number {
    return AT_ONCE - this.running.size - this.trials;
  }

  /** Every slot is taken: Run now and a dry run are refused until one ends. */
  busy(): boolean {
    return this.free() <= 0;
  }

  /** Runs the bot's watch once now (its timer, or "Run now"); null when it has none, one is running or no slot is free. */
  async run(id: string, now = new Date()): Promise<WatchRun | null> {
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    if (!b?.watch || this.running.has(id) || this.busy()) return null;
    this.running.add(id);
    const w = b.watch;
    try {
      return await this.runOnce(b, w, now);
    } catch (e) {
      // Its files could not be read or written: tried again later, not on every tick.
      log.warn('bot watch failed', b.name, (e as Error).message);
      w.fails = (w.fails ?? 0) + 1;
      w.nextRunAt = nextWatchRun(EVERY_MIN, w.fails, now);
      store.changed();
      return null;
    } finally {
      this.running.delete(id);
      const name = this.retired.get(id);
      if (name) {
        this.retired.delete(id);
        this.setAside(id, name);
      }
    }
  }

  /**
   * Makes `dir`'s package the bot's next approved version: copied to bots/<name>/v<N+1>, its hash kept, and run once
   * right after (T-0341) so its first run sets the base now, not at the next tick. It waits like any due run for a
   * free slot, a secret with no value or a paused bot (dueWatches). The day's analyses still count.
   */
  install(id: string, dir: string): BotWatch {
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    if (!b) throw new Error(t('err.noItem'));
    const pkg = readPackage(dir);
    if ('error' in pkg) throw new Error(pkg.error);
    const before = b.watch ? this.approved(id)?.manifest.mcpServers ?? {} : {};
    const versions = this.versions(b.name);
    const version = (versions.at(-1) ?? 0) + 1;
    const to = this.verDir(b.name, version);
    fs.mkdirSync(to, { recursive: true });
    for (const [name, body] of pkg.files) if (name !== GUIDE || body.length) fs.writeFileSync(path.join(to, name), body);
    const gone = [...versions, version].slice(0, -VERSIONS_KEEP);
    for (const v of gone) fs.rmSync(this.verDir(b.name, v), { recursive: true, force: true });
    const sha256 = folderDigest(to);
    const at = new Date().toISOString();
    // Each version's approval is kept by its folder, so an earlier one comes back only as it was approved.
    const approved = this.approvals(b.name);
    // The version it replaces keeps its approval too (one installed before versions.json had none), for a rollback.
    if (b.watch && !gone.includes(b.watch.version)) approved[String(b.watch.version)] ??= { sha256: b.watch.sha256, at: '' };
    for (const v of gone) delete approved[String(v)];
    approved[String(version)] = { sha256, at };
    writeLines(path.join(this.dir(b.name), APPROVED), [JSON.stringify(approved, null, 2)]);
    b.watch = { ...b.watch, version, sha256, nextRunAt: at, baseHash: null, fails: 0, blocked: false, pending: false };
    // A server that now starts another program or address is a new one: its switches and what it listed go (T-0344).
    const same = (n: string) => !!before[n] && !!pkg.manifest.mcpServers[n] && sameEndpoint(before[n], pkg.manifest.mcpServers[n]);
    const keep = <T>(o: Record<string, T> | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([n]) => same(n)));
    b.watch.mcp = keep(b.watch.mcp);
    b.watch.mcpTools = keep(b.watch.mcpTools);
    this.syncSetup(b, pkg.manifest);
    store.changed();
    // After the caller is done with the bot (a new one gets its id on the card first).
    setImmediate(() => this.tick());
    // Its servers' tools are listed now, so their switches show and its tasks can use them.
    if (Object.keys(pkg.manifest.mcpServers).length) setImmediate(() => { void this.refreshMcp(id).catch((e) => log.warn('bot MCP servers not listed', b.name, (e as Error).message)); });
    return b.watch;
  }

  /** Approves version `v` again as the next version (a rollback), when its folder is still what was approved. */
  rollback(id: string, v: number): BotWatch {
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    if (!b?.watch) throw new Error(t('err.noItem'));
    const dir = this.verDir(b.name, v);
    let digest: string | null = null;
    try { digest = folderDigest(dir); } catch { /* gone or unreadable */ }
    const bad = rollbackError(v, b.watch.version, this.approvals(b.name), digest);
    if (bad) throw new Error(t(`bot.err.rollback.${bad}`, { v }));
    return this.install(id, dir);
  }

  /**
   * The Script tab's view of the bot's approved version; null without a watch. When its files cannot be read, the
   * error with the kept versions, so one can still be rolled back to (T-0321).
   */
  script(id: string): ScriptView | ScriptError | null {
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    if (!b?.watch) return null;
    const approved = this.approvals(b.name);
    const versions = this.versions(b.name).reverse().map((v) => ({ v, at: approved[String(v)]?.at || null, approved: !!approved[String(v)] }));
    const d = this.draft(this.verDir(b.name, b.watch.version));
    if ('error' in d) return { error: d.error, version: b.watch.version, versions };
    const set = new Set(this.secretNames(id));
    return {
      version: b.watch.version, sha256: b.watch.sha256, at: approved[String(b.watch.version)]?.at || null, manifest: d.manifest, files: d.files,
      versions,
      secrets: d.manifest.secrets.map((name) => ({ name, set: set.has(name) })),
    };
  }

  /**
   * The programs the version in use requires (T-0343, the Tools tab), each found on the PATH or not, looked up now as a
   * run would; [] when the version cannot be read.
   */
  clis(id: string): { name: string; found: boolean }[] {
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    if (!b?.watch) return [];
    const d = this.draft(this.verDir(b.name, b.watch.version));
    if ('error' in d) throw new Error(d.error);
    this.syncSetup(b, d.manifest);
    const missing = new Set(b.watch.noCli);
    return d.manifest.requires.map((name) => ({ name, found: !missing.has(name) }));
  }

  /** The bot and its version in use while its files are still the ones approved; null otherwise (nothing of it may start). */
  private verified(id: string): { b: Bot; w: BotWatch; manifest: BotManifest } | null {
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    const w = b?.watch;
    if (!b || !w || w.blocked) return null;
    const dir = this.verDir(b.name, w.version);
    const pkg = readPackage(dir);
    if ('error' in pkg) return null;
    try { if (folderDigest(dir) !== w.sha256) return null; } catch { return null; }
    return { b, w, manifest: pkg.manifest };
  }

  /**
   * Lists the MCP servers of the version in use again (T-0344, the Tools tab's Refresh, and after an install): each
   * one's status and tools are kept in its watch. A server with a secret that has no value is not started: it needs
   * sign-in. `only`: that server alone.
   */
  refreshMcp(id: string, only?: string, again = false): Promise<void> {
    // A listing of another version is not this one's: an install lists its servers afresh.
    const key = `${id} ${(store.data.bots ?? []).find((x) => x.id === id)?.watch?.sha256 ?? ''} ${only ?? ''}`;
    const going = this.listing.get(key);
    // `again`: what it lists changed while one was on its way (a secret saved): listed once more after it.
    if (going) return again ? going.catch(() => undefined).then(() => this.refreshMcp(id, only)) : going;
    const p = this.listMcp(id, only).finally(() => this.listing.delete(key));
    this.listing.set(key, p);
    return p;
  }

  private async listMcp(id: string, only?: string) {
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    if (!b?.watch) throw new Error(t('err.noItem'));
    const v = this.verified(id);
    if (!v) throw new Error(t('bot.err.changed', { v: b.watch.version }));
    const m = v.manifest;
    const values = this.storedValues(id, m.secrets);
    const cwd = path.join(this.dir(b.name), 'state');
    fs.mkdirSync(cwd, { recursive: true });
    await Promise.all(Object.entries(m.mcpServers).filter(([n]) => !only || n === only).map(async ([name, def]) => {
      const s = resolveServer(def, values);
      const missing = serverSecrets(def).filter((n) => !(n in values));
      const seen: McpSeen = s
        ? await listServer(s, { cwd, timeoutMs: Math.min(m.timeoutSec, 60) * 1000, secrets: Object.values(values) })
        : { status: 'signin', tools: [], at: new Date().toISOString(), error: `No value for ${missing.join(', ')}` };
      this.keepSeen(v.w, name, seen);
    }));
  }

  /**
   * What a server answered, kept in the watch; a failed attempt keeps the tools last listed, so their switches stay in
   * view. Not kept when the watch was installed again meanwhile: it is the bot's no more.
   */
  private keepSeen(w: BotWatch, server: string, seen: McpSeen) {
    if (!(store.data.bots ?? []).some((x) => x.watch === w)) return;
    const prev = w.mcp?.[server];
    w.mcp = { ...w.mcp, [server]: seen.status === 'connected' ? seen : { ...seen, tools: prev?.tools ?? [] } };
    store.changed();
  }

  /** The user's switch for one tool of one of the bot's servers (its Tools tab): it wins over the default. */
  setTool(id: string, server: string, tool: string, on: boolean) {
    const w = (store.data.bots ?? []).find((x) => x.id === id)?.watch;
    if (!w || !MCP_SERVER_NAME.test(server) || !MCP_TOOL_NAME.test(tool) || !Object.hasOwn(this.approved(id)?.manifest.mcpServers ?? {}, server)) throw new Error(t('err.noItem'));
    w.mcpTools = { ...w.mcpTools, [server]: { ...w.mcpTools?.[server], [tool]: !!on } };
    store.changed();
  }

  /** Whether the bot's version in use declares MCP servers: its tasks then run on Claude (T-0344). */
  hasServers(id: string): boolean {
    return Object.keys(this.approved(id)?.manifest.mcpServers ?? {}).length > 0;
  }

  /**
   * The servers a session doing the bot's work starts (T-0344), by session name, their secrets filled in: only from a
   * version whose files are still the ones approved, and only those whose secrets all have a value. `secrets`: the
   * values its logs hide. Null when there are none.
   */
  sessionServers(id: string | null): { servers: Record<string, ResolvedServer>; secrets: string[] } | null {
    const v = id ? this.verified(id) : null;
    if (!v) return null;
    const values = this.storedValues(v.b.id, v.manifest.secrets);
    const servers: Record<string, ResolvedServer> = {};
    for (const [name, def] of Object.entries(v.manifest.mcpServers)) {
      const s = resolveServer(def, values);
      if (s) servers[sessionName(name)] = s;
    }
    return Object.keys(servers).length ? { servers, secrets: Object.values(values) } : null;
  }

  /** Each server's tools the bot may use now (its switches, else the default), by server name; null without a verified version. */
  allowedTools(id: string | null, readOnly = false): AllowedTools | null {
    const v = id ? this.verified(id) : null;
    if (!v) return null;
    // A report-only task (T-0345) keeps only the tools their server marks read-only.
    return new Map(Object.entries(v.manifest.mcpServers).map(([n, def]) => [n, new Set(serverTools(def, v.w.mcp?.[n]?.tools, v.w.mcpTools?.[n]).filter((x) => x.on && (!readOnly || x.read)).map((x) => x.name))]));
  }

  /** The files of the bot's version `v`, to compare with the one in use; null when it is not kept. */
  versionFiles(id: string, v: number): { name: string; text: string }[] | null {
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    if (!b || !Number.isInteger(v) || v < 1) return null;
    const d = this.draft(this.verDir(b.name, v));
    return 'error' in d ? null : d.files;
  }

  /**
   * The output of the run at `at`, and what it was compared with: what the last analysis saw when it changed (kept
   * beside it), else the run before it. Outputs older than the ones kept are null.
   */
  runOutput(id: string, at: string): RunOutput {
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    if (!b || !isRunAt(at)) return { out: null, before: null, after: null };
    const outDir = path.join(this.dir(b.name), 'out');
    const read = (f: string) => { try { return fs.readFileSync(path.join(outDir, f), 'utf8'); } catch { return null; } };
    const out = read(`${outStamp(at)}.txt`);
    if (out === null) return { out: null, before: null, after: null };
    let base = read(`${outStamp(at)}-base.txt`);
    if (base === null) {
      const prev = this.runs(id, 500).find((r) => r.at < at && !r.error);
      base = prev ? read(`${outStamp(prev.at)}.txt`) : null;
    }
    const m = this.approved(id)?.manifest;
    const values = Object.values(this.storedValues(b.id, m?.secrets ?? []));
    const show = (s: string) => scrubSecrets(normalizeOutput(s, m?.ignore ?? []).text, values);
    return { out: scrubSecrets(out, values).slice(0, OUTPUT_SHOW), before: base === null ? null : show(base), after: show(out) };
  }

  /** A folder of the bot for the file manager: its version in use, or its outputs. */
  folder(id: string, which: 'files' | 'out'): string | null {
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    if (!b?.watch) return null;
    const dir = which === 'out' ? path.join(this.dir(b.name), 'out') : this.verDir(b.name, b.watch.version);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  /**
   * A dry run of the version in use, with its secrets (the Script tab's Dry run): only while its files are still the
   * ones approved, as its timer would run them (T-0321).
   */
  async trialApproved(id: string): Promise<TrialRun | { error: string }> {
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    if (!b?.watch) return { error: t('err.noItem') };
    const dir = this.verDir(b.name, b.watch.version);
    let digest: string | null = null;
    try { digest = folderDigest(dir); } catch { /* gone or unreadable: not what was approved */ }
    if (b.watch.blocked || digest !== b.watch.sha256) return { error: t('bot.err.changed', { v: b.watch.version }) };
    return this.trial(id, dir, true);
  }

  /** The bot's runs, newest first. */
  runs(id: string, limit = 50): WatchRun[] {
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    if (!b) return [];
    const lines = readText(path.join(this.dir(b.name), 'runs.jsonl')).split('\n').filter(Boolean).slice(-Math.max(1, Math.min(limit, 500)));
    return lines.reverse().flatMap((l) => { try { return [JSON.parse(l) as WatchRun]; } catch { return []; } });
  }

  /** Names of the bot's secrets that have a value. */
  secretNames(id: string): string[] {
    return Object.keys(this.secrets()[id] ?? {}).sort();
  }

  /** Keeps a secret's value encrypted (OS encryption only: none means it is not kept), or drops it (`value` null or ''). */
  setSecret(id: string, name: string, value: string | null) {
    if (!(store.data.bots ?? []).some((b) => b.id === id)) throw new Error(t('err.noItem'));
    if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(name)) throw new Error(t('bot.err.secretName'));
    const all = this.secrets(true);
    const mine = { ...all[id] };
    if (value) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error(t('bot.err.noCrypt'));
      mine[name] = `enc:${safeStorage.encryptString(value).toString('base64')}`;
    } else delete mine[name];
    all[id] = mine;
    if (!Object.keys(mine).length) delete all[id];
    this.saveSecrets(all);
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    if (b) this.syncSetup(b);
    // The servers that use it are listed again with it: their status on the Tools tab follows (T-0344).
    for (const [server, def] of Object.entries(this.approved(id)?.manifest.mcpServers ?? {})) {
      if (serverSecrets(def).includes(name)) void this.refreshMcp(id, server, true).catch(() => undefined);
    }
  }

  /**
   * Keeps what the window shows of the manifest (`from`, else read from the version in use): the secrets with no value
   * (T-0339), the required programs not on the PATH and the interval (T-0647). With all of it set up again, a run that
   * was due goes at the next tick; one put off because a program was missing goes then too.
   */
  private syncSetup(b: Bot, from?: Pick<BotManifest, 'secrets' | 'requires' | 'every'>) {
    const w = b.watch;
    if (!w) return;
    let m = from;
    if (!m) {
      const pkg = readPackage(this.verDir(b.name, w.version));
      // An unreadable version says nothing about what it needs: what was known stays.
      if ('error' in pkg) return;
      m = pkg.manifest;
    }
    const miss = missingSecrets(m.secrets, Object.keys(this.storedValues(b.id, m.secrets)));
    const noCli = missingClis(m.requires, process.env);
    if (miss.join('|') === (w.missing ?? []).join('|') && noCli.join('|') === (w.noCli ?? []).join('|') && w.every === m.every) return;
    w.nextRunAt = runAfterSetup(w, noCli, new Date());
    if (miss.length) w.missing = miss;
    else delete w.missing;
    if (noCli.length) w.noCli = noCli;
    else delete w.noCli;
    w.every = m.every;
    store.changed();
  }

  /**
   * The bot is removed: its secrets go, and its folder (versions, runs, state) moves to bots/.removed/<name>-<id>, so
   * a new bot of the same name starts at v1 with nothing of the old one's (T-0321). Throws when either cannot be done.
   */
  forget(id: string, name: string) {
    // A run still going writes into the folder: it moves when that run ends.
    if (this.running.has(id)) this.retired.set(id, name);
    else this.setAside(id, name);
    const all = this.secrets(true);
    if (!all[id]) return;
    delete all[id];
    this.saveSecrets(all);
  }

  /** Moves a removed bot's folder aside; copied and then deleted when it cannot be moved (open elsewhere on Windows). */
  private setAside(id: string, name: string) {
    const from = this.dir(name);
    if (!fs.existsSync(from)) return;
    const to = path.join(this.root(), '.removed', `${name}-${id}`);
    try {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.rmSync(to, { recursive: true, force: true });
      try { fs.renameSync(from, to); } catch {
        fs.cpSync(from, to, { recursive: true });
        fs.rmSync(from, { recursive: true, force: true });
      }
    } catch (e) {
      log.warn('removed bot folder not set aside', name, (e as Error).message);
    }
  }

  /** A package folder's manifest and files as text (an empty guide left out), or why it is not one. */
  draft(dir: string): { manifest: BotManifest; files: { name: string; text: string }[] } | { error: string } {
    const pkg = readPackage(dir);
    if ('error' in pkg) return pkg;
    return { manifest: pkg.manifest, files: pkg.files.filter(([n, body]) => n !== GUIDE || body.length).map(([name, body]) => ({ name, text: body.toString('utf8') })) };
  }

  /** The bot's approved version as its folder holds it; null when it has none or it cannot be read. */
  approved(id: string): { version: number; manifest: BotManifest; files: { name: string; text: string }[] } | null {
    const b = (store.data.bots ?? []).find((x) => x.id === id);
    if (!b?.watch) return null;
    const d = this.draft(this.verDir(b.name, b.watch.version));
    return 'error' in d ? null : { version: b.watch.version, ...d };
  }

  /** The hash of a package folder's files, as an approval keeps it. Throws when the folder cannot be read. */
  digest(dir: string): string {
    return folderDigest(dir);
  }

  /** The number a bot's next approved version gets. */
  nextVersion(name: string): number {
    return (this.versions(name).at(-1) ?? 0) + 1;
  }

  /** A copy of a draft's files (bots/.proposals/<key>) that waits for the answer: what is approved is this copy, not the draft. */
  stage(dir: string, key: string): string {
    const pkg = readPackage(dir);
    if ('error' in pkg) throw new Error(pkg.error);
    const to = path.join(this.root(), '.proposals', key);
    fs.rmSync(to, { recursive: true, force: true });
    try {
      fs.mkdirSync(to, { recursive: true });
      for (const [name, body] of pkg.files) if (name !== GUIDE || body.length) fs.writeFileSync(path.join(to, name), body);
    } catch (e) {
      fs.rmSync(to, { recursive: true, force: true });
      throw e;
    }
    return to;
  }

  /** A staged copy's folder, when `dir` is one (bots/.proposals/<key>); what may be removed with its card. */
  isStaged(dir: string): boolean {
    return path.dirname(path.resolve(dir)) === path.join(this.root(), '.proposals');
  }

  /** Staged copies no open card names (left by a quit or a crash while a card waited). */
  sweepStaged(keep: string[]) {
    const at = path.join(this.root(), '.proposals');
    let names: string[];
    try { names = fs.readdirSync(at); } catch { return; }
    const kept = new Set(keep.map((d) => path.resolve(d)));
    for (const n of names) if (!kept.has(path.join(at, n))) fs.rmSync(path.join(at, n), { recursive: true, force: true });
  }

  /**
   * One run of a draft package for its builder (bot_dry_run): the same runner, limits and environment, in a folder of
   * its own that goes afterwards. The output is compared with the last one of `botId`, read from a copy. Its stored
   * secrets go in only with `secrets` (a run the user starts from the card): code nobody approved yet never gets them
   * from its builder. `repo` is the repository of a bot that is not made yet.
   */
  async trial(botId: string | null, dir: string, secrets: boolean, repo: string | null = null):Promise<TrialRun | { error: string }> {
    const pkg = readPackage(dir);
    if ('error' in pkg) return { error: pkg.error };
    const m = pkg.manifest;
    const b = botId ? (store.data.bots ?? []).find((x) => x.id === botId) : undefined;
    const values = b && secrets ? this.storedValues(b.id, m.secrets) : {};
    // The slot is taken right after the check, with no await between, so two calls never both get the last one.
    if (this.busy()) return { error: t('bot.err.busy', { n: AT_ONCE }) };
    this.trials++;
    let work = '';
    try {
      work = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-bot-trial-'));
      const stateDir = path.join(work, 'state');
      fs.mkdirSync(stateDir);
      // A copy of what an install copies: the script cannot change the files it came from (a staged proposal), and a
      // draft that needs more than them fails here as it would once installed (T-0321).
      const pkgDir = path.join(work, 'pkg');
      fs.mkdirSync(pkgDir);
      for (const [name, body] of pkg.files) if (name !== GUIDE || body.length) fs.writeFileSync(path.join(pkgDir, name), body);
      const prevFile = path.join(work, 'prev.txt');
      if (b) try { fs.copyFileSync(path.join(this.dir(b.name), 'out', 'last.txt'), prevFile); } catch { /* no run yet */ }
      let r: ScriptRun & { mcp?: string | null };
      if (m.mcp) r = await this.mcpRun(b?.watch, m, values, stateDir, false);
      else {
        const cmd = runtimeCommand(m.runtime, path.join(pkgDir, m.script), { execPath: process.execPath, platform: process.platform, pwsh: process.platform === 'win32' ? findPwsh() : null });
        const env = scriptEnv(process.env, { ...cmd.env, ...(m.github ? ghVars(b ?? (repo ? { repo } : undefined)) : {}), ...m.env, ...values, OMA_STATE: stateDir, OMA_PREV: prevFile, OMA_BOT: b?.name ?? 'trial' });
        r = await runScript({ cmd: cmd.cmd, args: cmd.args, cwd: stateDir, env, timeoutMs: m.timeoutSec * 1000, maxBytes: m.maxOutputKb * 1024, secrets: Object.values(values) });
      }
      const hide = (s: string) => scrubSecrets(s, Object.values(values));
      const norm = normalizeOutput(r.stdout, m.ignore);
      norm.text = hide(norm.text);
      const prev = readText(prevFile);
      const base = prev ? sha256(hide(normalizeOutput(prev, m.ignore).text)) : null;
      const hash = sha256(norm.text);
      return {
        exit: r.exit, timedOut: r.timedOut, ms: r.ms, bytes: r.bytes, truncated: r.truncated, spawnError: r.spawnError || r.mcp ? scrubSecrets(r.spawnError || r.mcp || '', Object.values(values)) : null,
        stdout: r.stdout.slice(0, TRIAL_SHOW), stderr: r.stderr, json: norm.json !== undefined && norm.json !== null,
        missing: m.secrets.filter((n) => !(n in values)),
        cli: missingClis(m.requires, process.env),
        changed: base ? hash !== base : null,
        analyze: base ? shouldAnalyze(m.analyzeWhen, { base, hash, flag: flagged(norm.json) }) : null,
      };
    } finally {
      this.trials--;
      if (work) fs.rmSync(work, { recursive: true, force: true });
    }
  }

  /** Each kept version's approval (versions.json): its hash and when. */
  private approvals(name: string): Record<string, { sha256: string; at: string }> {
    try { return JSON.parse(fs.readFileSync(path.join(this.dir(name), APPROVED), 'utf8')) as Record<string, { sha256: string; at: string }>; } catch { return {}; }
  }

  private versions(name: string): number[] {
    let names: string[] = [];
    try { names = fs.readdirSync(this.dir(name)); } catch { /* none yet */ }
    return names.map((n) => /^v(\d+)$/.exec(n)?.[1]).filter((n): n is string => !!n).map(Number).sort((a, b) => a - b);
  }

  /** Every bot's encrypted secrets; none when there is no file. `forWrite`: a file that cannot be read throws, so a save never drops the others. */
  private secrets(forWrite = false): Record<string, Record<string, string>> {
    let text: string;
    try { text = fs.readFileSync(this.secretsFile(), 'utf8'); } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT' || !forWrite) return {};
      throw e;
    }
    try { return JSON.parse(text) as Record<string, Record<string, string>>; } catch (e) {
      if (forWrite) throw new Error(`${path.basename(this.secretsFile())}: ${(e as Error).message}`, { cause: e });
      return {};
    }
  }

  private saveSecrets(all: Record<string, Record<string, string>>) {
    writeLines(this.secretsFile(), [JSON.stringify(all, null, 2)]);
  }

  /** The values of the secrets the manifest names, or the first one with none. */
  private secretValues(id: string, names: readonly string[]): { values: Record<string, string> } | { missing: string } {
    const values = this.storedValues(id, names);
    const missing = names.find((n) => !(n in values));
    return missing ? { missing } : { values };
  }

  /** The values of those of `names` that are kept and can be read. */
  private storedValues(id: string, names: readonly string[]): Record<string, string> {
    const mine = this.secrets()[id] ?? {};
    const values: Record<string, string> = {};
    for (const n of names) {
      const enc = mine[n];
      if (!enc?.startsWith('enc:')) continue;
      try { values[n] = safeStorage.decryptString(Buffer.from(enc.slice(4), 'base64')); } catch { /* not readable here: as if not kept */ }
    }
    return values;
  }

  private async runOnce(b: Bot, w: BotWatch, now: Date): Promise<WatchRun> {
    const at = now.toISOString();
    const started = Date.now();
    const line = (r: Partial<WatchRun>): WatchRun => {
      const run: WatchRun = { at, ms: Date.now() - started, exit: null, timedOut: false, bytes: 0, truncated: false, hash: null, changed: false, analysis: null, pending: !!w.pending, error: null, stderr: '', ...r };
      this.append(b.name, run, now);
      return run;
    };
    w.lastRunAt = at;
    // Only what was approved runs: a file changed, added to or taken from the version folder stops the watch.
    const ver = this.verDir(b.name, w.version);
    const pkg = readPackage(ver);
    let sum: string | null = null;
    try { sum = folderDigest(ver); } catch { /* unreadable: not what was approved */ }
    if ('error' in pkg || sum !== w.sha256) {
      w.blocked = true;
      w.nextRunAt = null;
      store.changed();
      log.warn('bot watch stopped: its files changed since approval', b.name);
      return line({ error: 'changed', stderr: 'error' in pkg ? pkg.error : `v${w.version} differs from the approved files.` });
    }
    // Run by hand after the files were put back: approved again as they are.
    if (w.blocked) w.blocked = false;
    const m = pkg.manifest;
    const sec = this.secretValues(b.id, m.secrets);
    this.syncSetup(b, m);
    if ('missing' in sec) return this.failed(w, m, now, line({ error: 'secret', stderr: `No value for the secret ${sec.missing}.` }));
    // A program it calls is not installed: the run would only fail inside the script, less clearly (T-0340).
    const cli = missingClis(m.requires, process.env);
    if (cli.length) return this.failed(w, m, now, line({ error: 'cli', cli, stderr: `Not found on the PATH: ${cli.join(', ')}` }));
    try {
      return await this.collect(b, w, m, pkg.guide, sec.values, now, line);
    } catch (e) {
      return this.failed(w, m, now, line({ error: 'io', stderr: scrubSecrets((e as Error).message, Object.values(sec.values)) }));
    }
  }

  /** The approved script's run and what follows from its output. `line` writes the run's history line. */
  private async collect(b: Bot, w: BotWatch, m: BotManifest, guide: string, values: Record<string, string>, now: Date, line: (r: Partial<WatchRun>) => WatchRun): Promise<WatchRun> {
    const at = now.toISOString();
    const secrets = Object.values(values);
    const scrub = (s: string) => scrubSecrets(s, secrets);
    // Parsing JSON undoes its escapes, which can bring a secret back: hidden again after (T-0321).
    const normalize = (s: string) => { const n = normalizeOutput(s, m.ignore); return { ...n, text: scrub(n.text) }; };
    // Installed again, or the bot removed, while it ran: what this run found belongs to nothing now.
    const gone = () => (store.data.bots ?? []).find((x) => x.id === b.id)?.watch !== w;
    const home = this.dir(b.name);
    const stateDir = path.join(home, 'state');
    const outDir = path.join(home, 'out');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(outDir, { recursive: true });
    const lastFile = path.join(outDir, 'last.txt');
    const baseFile = path.join(outDir, 'base.txt');
    let r: ScriptRun & { mcp?: string | null };
    if (m.mcp) r = await this.mcpRun(w, m, values, stateDir, true);
    else {
      const cmd = runtimeCommand(m.runtime, path.join(this.verDir(b.name, w.version), m.script), { execPath: process.execPath, platform: process.platform, pwsh: process.platform === 'win32' ? findPwsh() : null });
      const env = scriptEnv(process.env, { ...cmd.env, ...(m.github ? ghVars(b) : {}), ...m.env, ...values, OMA_STATE: stateDir, OMA_PREV: lastFile, OMA_BOT: b.name });
      r = await runScript({ cmd: cmd.cmd, args: cmd.args, cwd: stateDir, env, timeoutMs: m.timeoutSec * 1000, maxBytes: m.maxOutputKb * 1024, secrets });
    }
    const got = { exit: r.exit, timedOut: r.timedOut, bytes: r.bytes, truncated: r.truncated, stderr: r.stderr };
    if (gone()) return line({ ...got, error: 'changed' });
    if (r.mcp) return this.failed(w, m, now, line({ ...got, error: 'mcp', stderr: scrub(r.mcp) }));
    if (r.spawnError) return this.failed(w, m, now, line({ ...got, error: 'spawn', stderr: scrub(r.spawnError) }));
    if (r.timedOut || r.exit !== 0) return this.failed(w, m, now, line({ ...got, error: r.timedOut ? 'timeout' : 'exit' }));

    const out = r.stdout;
    const norm = normalize(out);
    const hash = sha256(norm.text);
    const stamp = outStamp(at);
    const outFile = path.join(outDir, `${stamp}.txt`);
    // What the last analysis saw, kept beside a changed output (its diff in Bot Home and the analysis).
    const seen = path.join(outDir, `${stamp}-base.txt`);
    fs.writeFileSync(outFile, out);
    fs.writeFileSync(lastFile, out);
    w.fails = 0;
    const changed = !!w.baseHash && hash !== w.baseHash;
    let diff: WatchRun['diff'];
    if (changed) {
      const before = readText(baseFile);
      fs.writeFileSync(seen, before);
      diff = diffCount(fileDiff(normalize(before).text, norm.text));
    }
    this.pruneOut(outDir);
    let analysis: string | null = null;
    let held: WatchRun['held'];
    if (!w.baseHash) {
      w.baseHash = hash;
      fs.writeFileSync(baseFile, out);
    } else if (shouldAnalyze(m.analyzeWhen, { base: w.baseHash, hash, flag: flagged(norm.json), pending: w.pending })) {
      const gate = analysisGate(w, m, now);
      if (gate !== 'go') { w.pending = true; held = gate; }
      else {
        const before = readText(baseFile);
        if (!changed) fs.writeFileSync(seen, before);
        const x = { guide, diff: lineDiff(normalize(before).text, norm.text), outFile, baseFile: seen, why: m.analyzeWhen, truncated: r.truncated };
        analysis = await this.handOn(b, m, x);
        if (gone()) return line({ ...got, exit: 0, hash, changed, analysis, diff });
        if (analysis) {
          w.pending = false;
          w.baseHash = hash;
          w.analyses = countAnalysis(w, now);
          w.lastAnalysisAt = at;
          fs.writeFileSync(baseFile, out);
        } else w.pending = true;
      }
    } else w.pending = false; // back to what the last analysis saw: nothing is owed any more
    w.nextRunAt = nextWatchRun(m.every, 0, now);
    store.changed();
    return line({ ...got, exit: 0, hash, changed, analysis, diff, held });
  }

  /**
   * A watch's MCP call (T-0344) as a script's run: what the tool answered, or in `mcp` why it did not (the server, the
   * tool, or its switch). `keep`: what the server listed on the way is kept in `w` for the Tools tab (a timer run).
   */
  private async mcpRun(w: BotWatch | undefined, m: BotManifest, values: Record<string, string>, cwd: string, keep: boolean): Promise<ScriptRun & { mcp: string | null }> {
    const x = m.mcp!;
    const def = m.mcpServers[x.server];
    const s = resolveServer(def, values);
    if (!s) return { exit: null, timedOut: false, ms: 0, stdout: '', bytes: 0, truncated: false, stderr: '', spawnError: null, mcp: `No value for ${serverSecrets(def).filter((n) => !(n in values)).join(', ')}` };
    const switches = w?.mcpTools?.[x.server];
    const r = await callTool(s, x.tool, x.args, {
      cwd, timeoutMs: m.timeoutSec * 1000, maxBytes: m.maxOutputKb * 1024, secrets: Object.values(values),
      allowed: (tools) => toolAllowed(def, tools, switches, x.tool),
    });
    if (w && keep) this.keepSeen(w, x.server, r.seen);
    const why = r.timedOut ? null : r.off ? `${x.tool}: off (Tools)` : r.error;
    return { exit: r.timedOut || why ? null : 0, timedOut: r.timedOut, ms: r.ms, stdout: r.stdout, bytes: r.bytes, truncated: r.truncated, stderr: r.stderr, spawnError: null, mcp: why };
  }

  /** Gives the finding to an analysis task or the Dispatcher; null when it could not (it is tried again next run). */
  private async handOn(b: Bot, m: BotManifest, x: { guide: string; diff: string; outFile: string; baseFile: string; why: BotManifest['analyzeWhen']; truncated: boolean }): Promise<string | null> {
    if (!this.hooks) return null;
    const title = t('bot.watchRun', { name: b.name });
    try {
      if (m.analyst === 'dispatcher') {
        this.hooks.send(b, title, `${botNote(b, botMemory(b.name))}\n${watchNote(x)}`);
        return 'dispatcher';
      }
      const allowed = this.allowedTools(b.id, b.permission === 'report');
      return await this.hooks.analyze(b, { title, prompt: analysisPrompt({ ...x, bot: b, memory: botMemory(b.name), mcpTools: allowed ? mcpToolNames(allowed) : [] }), model: m.model });
    } catch (e) {
      log.warn('bot watch could not hand on its finding', b.name, (e as Error).message);
      return null;
    }
  }

  /** A run that gave nothing to compare: the next one waits longer each time in a row. */
  private failed(w: BotWatch, m: BotManifest, now: Date, run: WatchRun): WatchRun {
    w.fails = (w.fails ?? 0) + 1;
    w.nextRunAt = nextWatchRun(m.every, w.fails, now);
    if (w.fails === FAILS_ERROR) log.warn('bot watch keeps failing', run.error);
    store.changed();
    return run;
  }

  private append(name: string, run: WatchRun, now: Date) {
    const f = path.join(this.dir(name), 'runs.jsonl');
    try {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.appendFileSync(f, `${JSON.stringify(run)}\n`);
      const kept = trimRuns(readText(f).split('\n').filter(Boolean), now);
      if (kept) writeLines(f, kept);
    } catch (e) { log.warn('bot watch history not written', (e as Error).message); }
  }

  /** The outputs of the newest runs stay, each with its base (last.txt and base.txt always). */
  private pruneOut(dir: string) {
    for (const f of prunedOut(fs.readdirSync(dir), OUT_KEEP)) fs.rmSync(path.join(dir, f), { force: true });
  }
}

export const botWatch = new BotWatches();
