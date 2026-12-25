import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { paths } from './paths';
import { loadSettings } from './settings';
import { debounce, ensureDir, month, nowIso, run, today } from './util';
import { commitAll, syncRepo } from './memorySync';
import { log } from './log';
import { t } from './i18n';
import { alreadySaved, cleanDecisionFile } from '../shared/decisionMemory';
import { TASK_HITS_MAX, botDigest, dispatcherDigest, memoryBudget, rankHits, workerDigest } from '../shared/memoryBudget';
import { archivedBotMemoryFile, botMemoryFile } from '../shared/bots';
import { memoryPathOk } from '../shared/memoryPath';
import { keepAdded, nearEntry, removeEntry, replaceEntry, sameEntry, withdrawnLines, type Miss } from '../shared/memoryEdit';
import type { MemoryFile, MemoryHit, MemoryHits, MemorySync } from '../shared/types';

/**
 * IDE memory: markdown under <home>/memory is the source of truth, versioned with git.
 * There are few files, so search reads them each time and scores by word matches.
 */

const root = () => paths().memory;
const GIT_ID = ['-c', 'user.name=Oh My Agent IDE', '-c', 'user.email=ide@localhost'];

export async function initMemory() {
  ensureDir(root());
  ensureDir(path.join(root(), 'repos'));
  ensureDir(path.join(root(), 'decisions'));
  ensureDir(path.join(root(), 'tasks'));
  const pref = path.join(root(), 'preferences.md');
  if (!fs.existsSync(pref)) fs.writeFileSync(pref, `# ${t('mem.prefTitle')}\n\n${t('mem.prefIntro')}\n`, 'utf8');
  if (!fs.existsSync(path.join(root(), '.git'))) {
    await run('git', ['init', '-q'], { cwd: root() });
    await run('git', ['add', '-A'], { cwd: root() });
    await run('git', [...GIT_ID, 'commit', '-q', '-m', 'Start memory'], { cwd: root() });
  }
  if (cleanDecisionFiles() > 0) await inTurn(() => commitAll(root(), 'Remove permission answers and repeats from decisions'));
  // What another PC saved comes in at launch; commits a failed push left behind go out.
  void syncMemory();
}

/**
 * 'synced' after each sync (the status changed), 'pulled' when a sync merged commits from the remote
 * (memory files changed on disk, so whoever holds them in a prompt reads them again).
 */
export const memoryEvents = new EventEmitter();

let sync: MemorySync = { remote: false, state: 'off', at: null, error: null, pulled: 0, pushed: 0, pending: 0 };
export const memorySync = (): MemorySync => ({ ...sync, remote: !!loadSettings().memoryRemote.trim() });

/** git runs one at a time on the folder: a commit never starts while a merge or push is under way. */
let chain: Promise<unknown> = Promise.resolve();
const inTurn = <T>(fn: () => Promise<T>): Promise<T> => {
  const p = chain.then(fn, fn);
  chain = p.catch(() => undefined);
  return p;
};

async function syncNow() {
  const remote = loadSettings().memoryRemote.trim();
  if (!remote) {
    sync = { remote: false, state: 'off', at: null, error: null, pulled: 0, pushed: 0, pending: 0 };
    memoryEvents.emit('synced');
    return;
  }
  sync = { ...sync, remote: true, state: 'syncing' };
  memoryEvents.emit('synced');
  const r = await syncRepo(root(), remote);
  if (!r.ok) log.warn('memory sync failed', r.error ?? '');
  sync = { remote: true, state: r.ok ? 'ok' : 'error', at: nowIso(), error: r.error, pulled: r.pulled, pushed: r.pushed, pending: r.pending };
  if (r.pulled > 0) memoryEvents.emit('pulled');
  memoryEvents.emit('synced');
}

/** Sync with the remote now: at launch, when its address changes, and from "Sync now". */
export function syncMemory(): Promise<void> {
  return inTurn(async () => {
    await commitAll(root(), 'Memory changes');
    await syncNow();
  });
}

const commitSoon = debounce((msg: string) => {
  void inTurn(async () => {
    await commitAll(root(), msg);
    // Also when nothing was committed: an earlier push may have failed and left commits behind.
    await syncNow();
  });
}, 1500);

function fileFor(scope: string, repo?: string | null) {
  switch (scope) {
    case 'preference': return path.join(root(), 'preferences.md');
    case 'repo': return path.join(root(), 'repos', `${(repo || 'misc').replace(/[^\w.-]+/g, '-')}.md`);
    case 'bot': return path.join(root(), botMemoryFile((repo || 'misc').replace(/[^\w-]+/g, '-')));
    case 'decision': return path.join(root(), 'decisions', `${month()}.md`);
    case 'task': return path.join(root(), 'tasks', `${month()}.md`);
    default: return path.join(root(), 'notes.md');
  }
}

/**
 * source: where the fact came from (task, Worker, decision ids), kept after the date. For scope 'bot', `repo` is the
 * bot's name and the fact goes to its own file (shared/bots.ts botMemoryFile).
 */
export function remember(scope: MemScope, text: string, repo?: string | null, source?: string) {
  return saveEntry(scope, text, repo, { source }).file;
}

export type MemScope = 'preference' | 'repo' | 'decision' | 'task' | 'note' | 'bot';
/** Scopes whose entries stand as rules: a save that repeats one is not added, and one can be replaced or taken out. */
const RULES: MemScope[] = ['preference', 'repo', 'bot', 'note'];
const relOf = (f: string) => path.relative(root(), f).replace(/\\/g, '/');

function fileOf(scope: MemScope, repo?: string | null) {
  const f = fileFor(scope, repo);
  ensureDir(path.dirname(f));
  if (!fs.existsSync(f)) {
    const title = scope === 'repo' ? t('mem.repoTitle', { name: repo ?? '' })
      : scope === 'bot' ? t('bot.memTitle', { name: repo ?? '' })
      : scope === 'decision' ? t('mem.decTitle', { month: month() })
      : scope === 'task' ? t('mem.taskTitle', { month: month() })
      : t('mem.notesTitle');
    fs.writeFileSync(f, `# ${title}\n\n`, 'utf8');
  }
  return f;
}

export interface Saved {
  file: string;
  /** Nothing was added: this saved entry already says it. */
  kept?: string;
  /** The saved entry the new one took the place of. */
  replaced?: string;
  /** `replaces` named no entry, or several: nothing was saved. */
  miss?: Miss;
}

/**
 * Save an entry (T-0393). An entry of a rule scope that repeats a saved one is not added (`kept`); with `replaces`
 * (a quote of a saved entry), the new entry takes that one's place, and nothing is saved when the quote names none.
 */
export function saveEntry(scope: MemScope, text: string, repo?: string | null, opts: { source?: string; replaces?: string } = {}): Saved {
  const f = fileOf(scope, repo);
  const file = relOf(f);
  const before = fs.readFileSync(f, 'utf8');
  // A decision already saved, on any day, is not saved again.
  if (scope === 'decision' && alreadySaved(before, text)) return { file };
  const entry = `- ${text.trim().replace(/\n/g, '\n  ')} _(${today()}${opts.source ? `, source: ${opts.source}` : ''})_`;
  if (RULES.includes(scope) && opts.replaces?.trim()) {
    const r = replaceEntry(before, opts.replaces, entry);
    if ('miss' in r) return { file, miss: r.miss };
    fs.writeFileSync(f, r.text, 'utf8');
    commitSoon(`${scope} replaced: ${text.slice(0, 60)}`);
    return { file, replaced: r.replaced };
  }
  // A bot's file holds records of its runs too: only the same text is a repeat there.
  const kept = RULES.includes(scope) ? sameEntry(before, text, scope === 'bot') : null;
  if (kept) return { file, kept };
  fs.appendFileSync(f, `${before.length && !before.endsWith('\n') ? '\n' : ''}${entry}\n`, 'utf8');
  commitSoon(`${scope}: ${text.slice(0, 60)}`);
  return { file };
}

/** Take the entry a quote names out of a rule scope's file (T-0393): a withdrawn rule, an ended instruction, a repeat. */
export function forgetEntry(scope: MemScope, quote: string, repo?: string | null): { file: string; removed: string } | { file: string; miss: Miss } {
  const f = fileFor(scope, repo);
  const file = relOf(f);
  if (!RULES.includes(scope) || !fs.existsSync(f)) return { file, miss: 'none' };
  const r = removeEntry(fs.readFileSync(f, 'utf8'), quote);
  if ('miss' in r) return { file, miss: r.miss };
  fs.writeFileSync(f, r.text, 'utf8');
  commitSoon(`${scope} forgotten: ${r.removed.replace(/^- /, '').slice(0, 60)}`);
  return { file, removed: r.removed };
}

/** The saved entry a "Remember this?" card would replace: the most alike in its file that is not a repeat (T-0393). */
export function nearSaved(scope: 'preference' | 'repo', text: string, repo?: string | null): string | null {
  return nearEntry(readOr(fileFor(scope, repo)), text);
}

/**
 * Take out of memory/decisions/*.md the permission answers and repeats saved before worthRemembering
 * (shared/decisionMemory.ts) chose what goes there. Each file it changes is copied to data/backups first, as it was.
 * Run at launch; a file with nothing to take out is not touched. Returns how many entries went.
 */
export function cleanDecisionFiles(): number {
  const dir = path.join(root(), 'decisions');
  let names: string[];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.md')); } catch { return 0; }
  let total = 0;
  const stamp = nowIso().replace(/[:.]/g, '-');
  for (const name of names) {
    const f = path.join(dir, name);
    try {
      const before = fs.readFileSync(f, 'utf8');
      const r = cleanDecisionFile(before);
      if (!r.removed) continue;
      ensureDir(paths().backups);
      fs.copyFileSync(f, path.join(paths().backups, `memory-decisions-${name.replace(/\.md$/, '')}-${stamp}.md`));
      fs.writeFileSync(f, r.text, 'utf8');
      total += r.removed;
      log.info(`memory: decisions/${name}: removed ${r.noise} permission and approval answers and ${r.repeats} repeats`);
    } catch (e) {
      log.warn(`memory: could not clean decisions/${name}`, (e as Error).message);
    }
  }
  return total;
}

/** Revise one preference line: replace the line holding the old text, or append. */
export function revisePreference(oldText: string, newText: string) {
  const f = fileFor('preference');
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  const key = oldText.trim().slice(0, 40);
  const idx = key ? lines.findIndex((l) => l.includes(key)) : -1;
  const line = `- ${newText.trim()} _(${today()}, ${t('mem.corrected')})_`;
  if (idx >= 0) lines[idx] = line;
  else lines.push(line);
  fs.writeFileSync(f, lines.join('\n'), 'utf8');
  commitSoon(`preference corrected: ${newText.slice(0, 60)}`);
}

function walk(dir: string, out: string[] = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}

export function listMemory(): MemoryFile[] {
  if (!fs.existsSync(root())) return [];
  return walk(root()).map((p) => {
    const rel = path.relative(root(), p).replace(/\\/g, '/');
    const st = fs.statSync(p);
    const text = fs.readFileSync(p, 'utf8');
    const first = text.split('\n').find((l) => l.startsWith('# '));
    const kind: MemoryFile['kind'] = rel === 'preferences.md' ? 'preference' : rel.startsWith('repos/') ? 'repo' : rel.startsWith('decisions/') ? 'decision' : rel.startsWith('tasks/') ? 'task' : 'other';
    return { path: rel, title: first ? first.slice(2).trim() : rel, kind, size: st.size, chars: text.replace(/\r\n/g, '\n').length, budget: memoryBudget(rel), updatedAt: st.mtime.toISOString() };
  }).sort((a, b) => (a.kind === 'preference' ? -1 : b.kind === 'preference' ? 1 : b.updatedAt.localeCompare(a.updatedAt)));
}

/** A memory file's full path. A prefix check let `../memory-x/a.md` and `.git/hooks/*` through (T-0322). */
function inside(rel: string) {
  const p = path.resolve(root(), rel);
  const back = path.relative(path.resolve(root()), p);
  if (!memoryPathOk(rel) || !back || back === '..' || back.startsWith(`..${path.sep}`) || path.isAbsolute(back)) throw new Error(t('mem.err.outside'));
  return p;
}

export function readMemory(rel: string) {
  return fs.readFileSync(inside(rel), 'utf8');
}

/** A bot's memory file, made with its heading when the bot is (T-0317); one already there is kept as it is. */
export function ensureBotMemory(name: string) {
  const f = fileFor('bot', name);
  if (fs.existsSync(f)) return;
  ensureDir(path.dirname(f));
  fs.writeFileSync(f, `# ${t('bot.memTitle', { name })}\n\n`, 'utf8');
  commitSoon(`bot: ${name}`);
}

/** What a bot's run is told it remembers: no heading, its newest entries within its budget (botDigest); '' with no file. */
export function botMemory(name: string): string {
  try { return botDigest(fs.readFileSync(fileFor('bot', name), 'utf8').replace(/^# .*\r?\n/, '').trim()); } catch { return ''; }
}

/** Each bot file's characters, read again only when its time or size changes: the snapshot asks on every push. */
const memChars = new Map<string, { key: string; n: number }>();

/** Characters of a bot's memory file as the Memory view counts them (T-0339); 0 with no file. */
export function botMemoryChars(name: string): number {
  const f = fileFor('bot', name);
  let st: fs.Stats;
  try { st = fs.statSync(f); } catch { memChars.delete(name); return 0; }
  const key = `${st.mtimeMs}|${st.size}`;
  const hit = memChars.get(name);
  if (hit?.key === key) return hit.n;
  let n = 0;
  try { n = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').length; } catch { /* gone meanwhile */ }
  memChars.set(name, { key, n });
  return n;
}

/** A bot's whole memory file, as its Memory tab shows it (T-0346); '' with no file. */
export function botMemoryText(name: string): string {
  try { return fs.readFileSync(fileFor('bot', name), 'utf8'); } catch { return ''; }
}

/** A tidied memory file in place of the old one (T-0346); the memory repository's commit keeps the old text. */
export function writeBotMemory(name: string, text: string) {
  const f = fileFor('bot', name);
  ensureDir(path.dirname(f));
  fs.writeFileSync(f, text, 'utf8');
  commitSoon(`tidied: bot ${name}`);
}

/**
 * A removed bot's memory file is kept as bots/<name>.<date>.md (T-0319), so a new bot of the same name starts with an
 * empty one. Gives the new path, or null when it had no file.
 */
export function archiveBotMemory(name: string): string | null {
  const f = fileFor('bot', name);
  if (!fs.existsSync(f)) return null;
  const rel = archivedBotMemoryFile(name, today(), (r) => fs.existsSync(path.join(root(), r)));
  fs.renameSync(f, path.join(root(), rel));
  commitSoon(`bot removed: ${name}`);
  return rel;
}

/**
 * Writes a memory file and gives the text written. `base`: the file as the editor took it; what was saved to the file
 * since (an entry the user agreed to, a Worker's lesson, a sync) is kept (memoryEdit.ts keepAdded).
 */
export function writeMemory(rel: string, content: string, base?: string): string {
  const f = inside(rel);
  const text = base !== undefined && fs.existsSync(f) ? keepAdded(base, fs.readFileSync(f, 'utf8'), content) : content;
  fs.writeFileSync(f, text, 'utf8');
  commitSoon(`edited: ${rel}`);
  return text;
}

function terms(q: string) {
  return q.toLowerCase().split(/[\s,.;:!?()"'`[\]{}]+/).filter((x) => x.length >= 2);
}

/** An agent's recall: newer lines first among equal matches, and at most TASK_HITS_MAX task summaries ahead of other files. */
export function searchMemory(query: string, limit = 8): MemoryHit[] {
  return rankHits(scoredHits(query), new Date(), TASK_HITS_MAX).slice(0, limit);
}

/** Hits `offset` to `offset + limit`, best first, out of `total` (the Memory view's "Show more", decision 85). */
export function searchMemoryPage(query: string, offset: number, limit: number): MemoryHits {
  const hits = rankHits(scoredHits(query), new Date());
  return { hits: hits.slice(offset, offset + limit), total: hits.length };
}

function scoredHits(query: string): MemoryHit[] {
  const ts = terms(query);
  if (!ts.length || !fs.existsSync(root())) return [];
  const hits: MemoryHit[] = [];
  for (const p of walk(root())) {
    const rel = path.relative(root(), p).replace(/\\/g, '/');
    const text = fs.readFileSync(p, 'utf8');
    // Task summaries and decisions are records, not rules: only notes and preferences hold withdrawals.
    const gone = /^(?:tasks|decisions)\//.test(rel) ? null : withdrawnLines(text);
    text.split('\n').forEach((line, i) => {
      const l = line.toLowerCase();
      let score = 0;
      for (const x of ts) if (l.includes(x)) score += x.length >= 4 ? 2 : 1;
      if (score > 0 && line.trim().length > 2) {
        hits.push({ path: rel, line: i + 1, text: line.trim(), score: score + (rel === 'preferences.md' ? 1 : 0), ...(gone?.has(i + 1) ? { withdrawn: true } : {}) });
      }
    });
  }
  return hits;
}

const readOr = (f: string) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };

/** Digest for the Dispatcher's (and the advisor's) prompt: preferences and repository notes, each in its budget, newest kept. */
export function memoryDigest(maxChars = 6000) {
  const dir = path.join(root(), 'repos');
  let names: string[] = [];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.md')); } catch { /* none yet */ }
  const repos = names.map((n) => {
    const f = path.join(dir, n);
    try { return { text: fs.readFileSync(f, 'utf8'), updatedAt: fs.statSync(f).mtime.toISOString() }; } catch { return { text: '', updatedAt: '' }; }
  });
  return dispatcherDigest(readOr(fileFor('preference')), repos, maxChars);
}

/** The short digest in a Worker's prompt: the preferences and its repository's note (decision 293). */
export function workerMemoryDigest(repo: string | null) {
  return workerDigest(readOr(fileFor('preference')), repo ? readOr(fileFor('repo', repo)) : '');
}
