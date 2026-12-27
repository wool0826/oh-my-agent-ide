import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { loadSettings } from './settings';
import { debounce, ensureDir, month, nowIso, run, today } from './util';
import { commitAll, commitHas, syncRepo } from './memorySync';
import { backupMemoryFile, memoryAbs, memoryRel, memoryRoot as root, memoryTexts, readToChange, walkMemory, writeMemoryText } from './memoryFiles';
import { cleanAfterPull, coreEntries, coreWritten, markMoved, moveDone, moveToTopics } from './memoryMove';
import { log } from './log';
import { t } from './i18n';
import { alreadySaved, cleanDecisionFile } from '../shared/decisionMemory';
import { TASK_HITS_MAX, botDigest, coreRoom, dispatcherDigest, helperDigest, memoryBudget, overBudget, rankHits, wordScore, workerDigest } from '../shared/memoryBudget';
import { MOVED_FILE } from '../shared/memoryMove';
import { toldOf } from '../shared/memoryNews';
import { coreFile, isCore, placeEntry, ruleFile, sameRepo, topicFile, topicHead, topicSlug, type MemText, type RuleScope } from '../shared/memoryTopics';
import { archivedBotMemoryFile, botMemoryFile } from '../shared/bots';
import { memoryPathOk } from '../shared/memoryPath';
import { searchWords } from '../shared/searchWords';
import {
  appendEntry, fileEntries, findEntryIn, keepAdded, nearEntry, quotedFrom, sameEntry, swapEntry, withdrawnLines,
  type Entry, type Miss, type Saved,
} from '../shared/memoryEdit';
import type { MemoryFile, MemoryHit, MemoryHits, MemorySync } from '../shared/types';

/**
 * IDE memory: markdown under <home>/memory is the source of truth, versioned with git.
 * There are few files, so search reads them each time and scores by word matches.
 * Preferences and repository notes are a core file, which prompts hold, and topic files, which an index names (T-0670).
 */

const GIT_ID = ['-c', 'user.name=Oh My Agent IDE', '-c', 'user.email=ide@localhost'];

export async function initMemory() {
  ensureDir(root());
  ensureDir(path.join(root(), 'repos'));
  ensureDir(path.join(root(), 'decisions'));
  ensureDir(path.join(root(), 'tasks'));
  const pref = memoryAbs('preferences.md');
  if (!fs.existsSync(path.join(root(), '.git')) && !walkMemory().length) markMoved();
  if (!fs.existsSync(pref)) fs.writeFileSync(pref, `# ${t('mem.prefTitle')}\n\n${t('mem.prefIntro')}\n`, 'utf8');
  if (!fs.existsSync(path.join(root(), '.git'))) {
    await run('git', ['init', '-q'], { cwd: root() });
    await run('git', ['add', '-A'], { cwd: root() });
    await run('git', [...GIT_ID, 'commit', '-q', '-m', 'Start memory'], { cwd: root() });
  }
  if (cleanDecisionFiles() > 0) await inTurn(() => commitAll(root(), 'Remove permission answers and repeats from decisions'));
  // With a remote the move waits for its first good sync (settle): another PC may have done it already.
  if (!loadSettings().memoryRemote.trim()) await inTurn(moveIfDue);
  // What another PC saved comes in at launch; commits a failed push left behind go out.
  void syncMemory();
}

/**
 * 'synced' after each sync (the status changed). What a pull brought in needs no event: the Dispatcher tells its session
 * what differs with its next message (T-0670).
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

/** The one move of the entries into topics (memoryMove.ts); what was last saved is committed first. */
async function moveIfDue(): Promise<boolean> {
  return moveDone() ? false : moveNow();
}
async function moveNow(keep?: ReadonlySet<string>): Promise<boolean> {
  await commitAll(root(), 'Memory changes');
  return moveToTopics(keep) && commitAll(root(), 'Move memory entries into topic files');
}

/**
 * After a sync that reached the remote: the move when it is due, and what an older app on another PC brought back taken
 * out again. That is looked for each time, also with nothing pulled: a file may have been locked the last time.
 */
async function settle(merged: string | null, had: ReadonlySet<string>): Promise<boolean> {
  if (!moveDone()) return moveNow();
  const cleaned = cleanAfterPull() && await commitAll(root(), 'Take moved memory entries out of the core files again');
  // A remote from before topics joined a folder that has them: its entries move too, this PC's core stays as it is.
  const old = !!merged && !(await commitHas(root(), merged, MOVED_FILE));
  return (old && await moveNow(had)) || cleaned;
}

async function syncNow() {
  const remote = loadSettings().memoryRemote.trim();
  if (!remote) {
    sync = { remote: false, state: 'off', at: null, error: null, pulled: 0, pushed: 0, pending: 0 };
    memoryEvents.emit('synced');
    return;
  }
  sync = { ...sync, remote: true, state: 'syncing' };
  memoryEvents.emit('synced');
  let had = coreEntries();
  let r = await syncRepo(root(), remote);
  // What was merged is settled also when the push after it failed: the next sync has nothing to pull.
  for (let i = 0; (r.ok || r.merged) && await settle(r.merged, had) && r.ok && i < 3; i++) {
    had = coreEntries();
    const again = await syncRepo(root(), remote);
    r = { ...again, pulled: r.pulled + again.pulled, pushed: r.pushed + again.pushed };
  }
  if (!r.ok) log.warn('memory sync failed', r.error ?? '');
  sync = { remote: true, state: r.ok ? 'ok' : 'error', at: nowIso(), error: r.error, pulled: r.pulled, pushed: r.pushed, pending: r.pending };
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
    case 'preference': case 'repo': return memoryAbs(coreFile(scope, repo));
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
/** The scopes with topic files. */
const inTopics = (scope: MemScope): scope is RuleScope => scope === 'preference' || scope === 'repo';

const titleOf = (scope: MemScope, repo?: string | null) => (scope === 'preference' ? t('mem.prefTitle')
  : scope === 'repo' ? t('mem.repoTitle', { name: repo ?? '' })
  : scope === 'bot' ? t('bot.memTitle', { name: repo ?? '' })
  : scope === 'decision' ? t('mem.decTitle', { month: month() })
  : scope === 'task' ? t('mem.taskTitle', { month: month() })
  : t('mem.notesTitle'));

/**
 * The files a scope's entries are in: its one file, and behind it the topic files of the preferences or a repository.
 * One that cannot be read throws: a save on an empty text would write over its entries.
 */
function scopeFiles(scope: MemScope, repo?: string | null): MemText[] {
  const rel = memoryRel(fileFor(scope, repo));
  const own = inTopics(scope) ? ruleFile(rel) : null;
  const topics = !own ? [] : memoryTexts(readToChange).filter((f) => {
    const r = ruleFile(f.rel);
    return !!r && r.topic !== null && r.scope === own.scope && sameRepo(r.repo, own.repo);
  }).sort((a, b) => (a.rel < b.rel ? -1 : 1));
  return [{ rel, text: readToChange(rel) }, ...topics];
}

interface Found { f: MemText; e: Entry }

/** The saved entry a quote names: in the file it was quoted with when that is one of `files`, else in any of them. */
function findSaved(files: MemText[], quote: string): Found | Miss {
  const from = quotedFrom(quote);
  const named = files.filter((f) => f.rel === from?.file);
  for (const pool of named.length ? [named, files] : [files]) {
    const r = findEntryIn(pool.map((f) => f.text), named.length ? from!.text : quote);
    if (typeof r !== 'string') return { f: pool[r.at], e: r.e };
    if (r === 'many' || pool === files) return r;
  }
  return 'none';
}

/** How a miss names where it looked. */
const lookedIn = (files: MemText[]) => (files.length > 1 ? `${files[0].rel} or its topic files` : files[0].rel);

function writeEntryFile(rel: string, text: string) {
  writeMemoryText(rel, text);
  coreWritten(rel);
}

export interface SaveOpts {
  source?: string;
  /** A quote of the saved entry the new one takes the place of. */
  replaces?: string;
  /** The topic file it goes to (T-0670); with `about`, what a new one holds and when to read it. */
  topic?: string;
  about?: string;
  /** To the core file, which every prompt holds. */
  always?: boolean;
}

/**
 * Save an entry (T-0393). An entry of a rule scope that repeats a saved one is not added (`kept`); with `replaces`
 * the new entry takes that one's place, and nothing is saved when the quote names none. A preference or repository
 * entry goes to the core or a topic file (T-0670): the one asked for, else the one it replaces is in, else by its words.
 */
export function saveEntry(scope: MemScope, text: string, repo?: string | null, opts: SaveOpts = {}): Saved {
  return save(scope, text, repo, opts, opts.source ? `source: ${opts.source}` : '');
}

function save(scope: MemScope, text: string, repo: string | null | undefined, opts: SaveOpts, tag: string, found: Found | null = null): Saved {
  const files = scopeFiles(scope, repo);
  const home = files[0];
  const rules = RULES.includes(scope);
  // A decision already saved, on any day, is not saved again.
  if (scope === 'decision' && alreadySaved(home.text, text)) return { file: home.rel };
  const entry = `- ${text.trim().replace(/\n/g, '\n  ')} _(${today()}${tag ? `, ${tag}` : ''})_`;
  // A topic's file as it is there, whatever its case; else the one it would get.
  const pathOf = (topic: string) => files.slice(1).find((f) => ruleFile(f.rel)!.topic!.toLowerCase() === topic)?.rel ?? topicFile(scope as RuleScope, repo, topic);
  const asked = !inTopics(scope) ? null : opts.always ? home.rel : opts.topic?.trim() ? pathOf(topicSlug(opts.topic)) : null;
  let old = found;
  if (!old && rules && opts.replaces?.trim()) {
    const r = findSaved(files, opts.replaces);
    if (typeof r === 'string') return { file: lookedIn(files), miss: r };
    old = r;
  }
  if (!old && rules) {
    for (const f of files) {
      // A bot's file holds records of its runs too: only the same text is a repeat there.
      const kept = sameEntry(f.text, text, scope === 'bot');
      if (!kept) continue;
      if (!asked || asked === f.rel) return { file: f.rel, kept };
      // Saved already, but asked for in another file: it moves there.
      old = { f, e: fileEntries(f.text).find((e) => e.text === kept)! };
      break;
    }
  }
  const done = (rel: string, now: string): Saved => {
    commitSoon(`${scope}${old ? ' replaced' : ''}: ${text.slice(0, 60)}`);
    return {
      file: rel, ...(old ? { replaced: old.e.text } : {}), ...(old && old.f.rel !== rel ? { from: old.f.rel } : {}),
      ...(inTopics(scope) && overBudget(now.replace(/\r\n/g, '\n').length, memoryBudget(rel)) ? { over: true } : {}),
    };
  };
  if (old && (!asked || asked === old.f.rel)) {
    const now = swapEntry(old.f.text, old.e, entry);
    writeEntryFile(old.f.rel, now);
    return done(old.f.rel, now);
  }
  let to = home.rel;
  let head = `# ${titleOf(scope, repo)}\n\n`;
  if (inTopics(scope)) {
    const topics = files.slice(1).map((f) => ruleFile(f.rel)!.topic!.toLowerCase());
    const place = placeEntry({ scope, text, source: opts.source, topic: opts.topic, always: opts.always, about: opts.about, topics, room: coreRoom(scope, home.text, entry) });
    if ('refused' in place) return { file: home.rel, refused: place.refused, topics };
    if (place.topic !== null) {
      to = pathOf(place.topic);
      head = topicHead(scope, repo, place.topic, place.about);
    }
  }
  const now = appendEntry(readToChange(to) || head, entry);
  // The new one first: cut off here, an entry is there twice, never gone.
  writeEntryFile(to, now);
  if (old) writeEntryFile(old.f.rel, swapEntry(old.f.text, old.e, null));
  return done(to, now);
}

/** Take the entry a quote names out of a rule scope's files (T-0393): a withdrawn rule, an ended instruction, a repeat. */
export function forgetEntry(scope: MemScope, quote: string, repo?: string | null): { file: string; removed: string } | { file: string; miss: Miss } {
  const files = scopeFiles(scope, repo);
  const r = RULES.includes(scope) ? findSaved(files, quote) : 'none';
  if (typeof r === 'string') return { file: lookedIn(files), miss: r };
  writeEntryFile(r.f.rel, swapEntry(r.f.text, r.e, null));
  commitSoon(`${scope} forgotten: ${r.e.text.replace(/^- /, '').slice(0, 60)}`);
  return { file: r.f.rel, removed: r.e.text };
}

/** The saved entry a "Remember this?" card would replace: the most alike in its scope that is not a repeat (T-0393). */
export function nearSaved(scope: RuleScope, text: string, repo?: string | null): string | null {
  return nearEntry(allText(scope, repo), text);
}

const allText = (scope: RuleScope, repo?: string | null) => scopeFiles(scope, repo).map((f) => f.text.trim()).filter(Boolean).join('\n\n');

/** Everything saved of a repository, its core file and its topics as one text (T-0670), for a PR from its notes. */
export const repoMemory = (repo: string) => allText('repo', repo);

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
      backupMemoryFile(`decisions/${name}`, stamp);
      fs.writeFileSync(f, r.text, 'utf8');
      total += r.removed;
      log.info(`memory: decisions/${name}: removed ${r.noise} permission and approval answers and ${r.repeats} repeats`);
    } catch (e) {
      log.warn(`memory: could not clean decisions/${name}`, (e as Error).message);
    }
  }
  return total;
}

/** The user corrected an answer given for them: the preference it was based on is revised, or a new one is saved. */
export function revisePreference(basis: string, newText: string) {
  const files = scopeFiles('preference');
  const r = findSaved(files, basis);
  const key = basis.trim().slice(0, 40);
  const holds = (f: MemText) => (key ? fileEntries(f.text).find((e) => e.text.includes(key)) : undefined);
  const f = typeof r === 'string' ? files.find(holds) : undefined;
  save('preference', newText, null, {}, t('mem.corrected'), typeof r !== 'string' ? r : f ? { f, e: holds(f)! } : null);
}

export function listMemory(): MemoryFile[] {
  return walkMemory().map((p) => {
    const rel = memoryRel(p);
    const st = fs.statSync(p);
    const text = fs.readFileSync(p, 'utf8');
    const first = text.split('\n').find((l) => l.startsWith('# '));
    const kind: MemoryFile['kind'] = ruleFile(rel)?.scope ?? (rel.startsWith('decisions/') ? 'decision' : rel.startsWith('tasks/') ? 'task' : 'other');
    return { path: rel, title: first ? first.slice(2).trim() : rel, kind, size: st.size, chars: text.replace(/\r\n/g, '\n').length, budget: memoryBudget(rel), updatedAt: st.mtime.toISOString() };
  }).sort((a, b) => place(a) - place(b) || (place(a) === 1 ? (a.path < b.path ? -1 : 1) : b.updatedAt.localeCompare(a.updatedAt)));
}
/** In the Memory view's list: the preferences, their topics by name, then the last changed first. */
const place = (f: MemoryFile) => (f.kind !== 'preference' ? 2 : isCore(f.path) ? 0 : 1);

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
  const f = fileFor('bot', name);
  try { return botDigest(fs.readFileSync(f, 'utf8').replace(/^# .*\r?\n/, '').trim(), memoryRel(f)); } catch { return ''; }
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
  coreWritten(rel);
  commitSoon(`edited: ${rel}`);
  return text;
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
  const ts = searchWords(query);
  if (!ts.length) return [];
  const hits: MemoryHit[] = [];
  for (const p of walkMemory()) {
    const rel = memoryRel(p);
    const text = fs.readFileSync(p, 'utf8');
    // Task summaries and decisions are records, not rules: only notes and preferences hold withdrawals.
    const gone = /^(?:tasks|decisions)\//.test(rel) ? null : withdrawnLines(text);
    text.split('\n').forEach((line, i) => {
      const score = wordScore(line, ts);
      if (score > 0 && line.trim().length > 2) {
        hits.push({ path: rel, line: i + 1, text: line.trim(), score: score + (ruleFile(rel)?.scope === 'preference' ? 1 : 0), ...(gone?.has(i + 1) ? { withdrawn: true } : {}) });
      }
    });
  }
  return hits;
}

/** The Dispatcher's prompt: the core files and the index of the others. */
export const memoryDigest = () => dispatcherDigest(memoryTexts());

/** A Worker's prompt: its repository's core file and the preferences', and the index of their topics (decision 293). */
export const workerMemoryDigest = (repo: string | null) => workerDigest(memoryTexts(), repo);

/** For a helper with no tools: the core files and what the topic files say on the subject (a question, an exchange). */
export const helperMemoryDigest = (repo: string | null, about: string, maxChars?: number) => helperDigest(memoryTexts(), repo, searchWords(about), new Date(), maxChars);

/** What a prompt built now would tell of memory: compared later to tell a running session what changed (memoryNews.ts). */
export const memoryTold = () => toldOf(memoryTexts());
