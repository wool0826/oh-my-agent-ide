// What of memory goes into a prompt, and how recall ranks memory lines (decision 293). Prompts hold the core files and
// the index of the others (T-0670, memoryTopics.ts); a helper, which cannot open a file, gets the entries that match.
import { fileEntries } from './memoryEdit';
import { isCore, memoryIndex, repoSlug, ruleFile, type MemText, type RuleScope } from './memoryTopics';

/**
 * Characters a file should hold at most: a core file (preferences.md, repos/<repo>.md), a topic file, and what a bot's
 * run is told of its bots/<name>.md (T-0319). Past it a core or a bot's file is told by its newest entries only.
 */
export const MEM_BUDGET = { preference: 1500, repo: 1500, topic: 4000, bot: 1500 } as const;
/** Characters of memory in each kind of prompt, the index included. */
export const DIGEST_MAX = { dispatcher: 5000, worker: 4000, helper: 4000 } as const;
/** Lines from tasks/ among an agent's recall results before the other files' lines. */
export const TASK_HITS_MAX = 3;
/** Below this, a part is left out rather than cut to a title and "…". */
const MIN_PART = 120;
const MORE = '…';

/** Characters the file should hold at most; null when it has no limit (a record, the notes). */
export function memoryBudget(rel: string): number | null {
  const rule = ruleFile(rel);
  if (rule) return rule.topic === null ? MEM_BUDGET[rule.scope] : MEM_BUDGET.topic;
  // A bot's file, not one kept from a removed bot (bots/<name>.<date>.md).
  if (/^bots\/[a-z0-9-]+\.md$/.test(rel)) return MEM_BUDGET.bot;
  return null;
}

/** The scope's core file has room for one more entry. */
export const coreRoom = (scope: RuleScope, text: string, entry: string) => text.replace(/\r\n/g, '\n').trim().length + entry.length + 1 <= MEM_BUDGET[scope];

const isEntry = (l: string) => /^(?:[-*]|\d+\.) /.test(l);

/** A file's leading headings, then its blocks: an entry with its indented lines, or any other line. */
function blocks(text: string) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const head: string[] = [];
  let i = 0;
  for (; i < lines.length && (lines[i].startsWith('# ') || !lines[i].trim()); i++) if (lines[i].trim()) head.push(lines[i]);
  const items: string[] = [];
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) continue;
    if (/^\s/.test(l) && items.length) items[items.length - 1] += `\n${l}`;
    else items.push(l);
  }
  return { head: head.join('\n'), items };
}

/** Whether the file holds any entry (a "- …" or "1. …" line); a file with only its title and intro adds nothing to a digest. */
export function hasEntries(text: string) {
  return text.split(/\r?\n/).some(isEntry);
}

/**
 * The file in at most `max` characters: its title and its newest entries, whole. Entries are appended, so the newest
 * are last and the oldest go first; a line after the title says how many were left out and of which `file` (T-0670).
 */
export function fitNewest(text: string, max: number, file = ''): string {
  const all = text.replace(/\r\n/g, '\n').trim();
  if (all.length <= max) return all;
  const { head, items } = blocks(all);
  const left = (n: number) => (n && file ? `${MORE} ${n} older ${n === 1 ? 'entry' : 'entries'} in ${file}` : MORE);
  const kept: string[] = [];
  let used = (head ? head.length + 1 : 0) + left(items.length).length + 1;
  for (let k = items.length - 1; k >= 0; k--) {
    if (used + items[k].length + 1 > max) break;
    kept.unshift(items[k]);
    used += items[k].length + 1;
  }
  // Not even the newest entry fits whole: its start, cut.
  if (!kept.length && items.length) kept.push(items[items.length - 1].slice(0, Math.max(0, max - used - MORE.length)) + MORE);
  return [head, left(items.slice(0, items.length - kept.length).filter(isEntry).length), ...kept].filter(Boolean).join('\n').slice(0, max);
}

export interface DigestPart { text: string; budget: number; file?: string }

/**
 * Each part cut to its budget, newest entries first; room a short part leaves goes, in order, to the parts that were
 * cut, and the whole, joined with blank lines, stays within `total` (the last parts give way first). Parts with no
 * entries are left out.
 */
export function fitParts(parts: DigestPart[], total: number): string[] {
  const texts = parts.map((p) => (hasEntries(p.text) ? p.text.replace(/\r\n/g, '\n').trim() : ''));
  const need = texts.map((t) => t.length);
  const give = parts.map((p, i) => Math.min(need[i], p.budget));
  // The blank line between two parts counts too.
  const gaps = Math.max(0, texts.filter(Boolean).length - 1) * 2;
  let left = total - gaps - give.reduce((a, b) => a + b, 0);
  for (let i = give.length - 1; i >= 0 && left < 0; i--) {
    const cut = Math.min(give[i], -left);
    give[i] -= cut;
    left += cut;
  }
  for (let i = 0; i < give.length && left > 0; i++) {
    const more = Math.min(need[i] - give[i], left);
    give[i] += more;
    left -= more;
  }
  return texts.map((t, i) => (give[i] >= need[i] ? t : give[i] < MIN_PART ? '' : fitNewest(t, give[i], parts[i].file)));
}

/** A memory file and when it last changed. */
export interface MemoryText extends MemText { updatedAt: string }

/** Above the index in a prompt. */
const INDEX_HEAD = 'Not shown here. Open a file with recall files before the work its line names:';
const indexPart = (files: MemText[]) => { const ls = memoryIndex(files); return ls.length ? [INDEX_HEAD, ...ls].join('\n') : ''; };

/** The core files that hold an entry: the preferences, then the repositories' most recently changed first. */
const cores = (files: MemoryText[]) => files.filter((f) => isCore(f.rel) && hasEntries(f.text))
  .sort((a, b) => Number(b.rel === 'preferences.md') - Number(a.rel === 'preferences.md') || b.updatedAt.localeCompare(a.updatedAt) || (a.rel < b.rel ? -1 : 1));

const hidden = (rels: string[]) => {
  if (!rels.length) return '';
  const shown = rels.slice(0, 5).join(', ');
  return `${MORE} Core rules not shown, open before work there: ${shown}${rels.length > 5 ? ` and ${rels.length - 5} more in repos/` : ''}`;
};

/** The core files in `total` characters, in the order given; one with no room left is named instead. */
function coreText(files: MemText[], total: number): string {
  const parts = files.map((f) => ({ text: f.text, budget: memoryBudget(f.rel)!, file: f.rel }));
  let out = fitParts(parts, total);
  let line = '';
  for (let n = 0; n < files.length; n++) {
    const next = hidden(files.filter((_, i) => !out[i]).map((f) => f.rel));
    if (next.length <= line.length) break;
    line = next;
    out = fitParts(parts, total - line.length - 2);
  }
  return [...out, hidden(files.filter((_, i) => !out[i]).map((f) => f.rel))].filter(Boolean).join('\n\n');
}

const withIndex = (core: MemText[], indexed: MemText[], total: number) => {
  const index = indexPart(indexed);
  return [coreText(core, total - (index ? index.length + 2 : 0)), index].filter(Boolean).join('\n\n');
};

/** The Dispatcher's digest: every core file and the index of the others. */
export function dispatcherDigest(files: MemoryText[], total: number = DIGEST_MAX.dispatcher): string {
  return withIndex(cores(files), files, total);
}

/** The files a repository's work is about: its own, the preferences, and what belongs to no repository. */
const ofRepo = (files: MemoryText[], repo: string | null) => files.filter((f) => {
  const r = ruleFile(f.rel);
  return !r || r.scope === 'preference' || (repo !== null && r.repo === repoSlug(repo));
});

/** A Worker's digest: its repository's core file first, the preferences' core, and the index of both and of the rest. */
export function workerDigest(files: MemoryText[], repo: string | null, total: number = DIGEST_MAX.worker): string {
  const mine = ofRepo(files, repo);
  return withIndex(cores(mine).reverse(), mine, total);
}

/** Entries a helper gets out of the topic files at most, and the word score one needs. */
const HELPER_ENTRIES = 8;
const HELPER_SCORE = 2;

/**
 * What a helper with no tools is told (the advisor, the away judge, the check for a "Remember this?" card): the core
 * files, and out of the topic files the entries that share most words with what it is about. `repo` null: every one's.
 */
export function helperDigest(files: MemoryText[], repo: string | null, words: string[], now: Date, total: number = DIGEST_MAX.helper): string {
  const mine = repo === null ? files : ofRepo(files, repo);
  const core = coreText(cores(mine), total);
  const found = mine.filter((f) => !isCore(f.rel) && !/^(?:bots|tasks|decisions)\//.test(f.rel))
    .flatMap((f) => fileEntries(f.text).map((e) => ({ path: f.rel, text: e.text, score: wordScore(e.text, words) })))
    .filter((x) => x.score >= HELPER_SCORE);
  const head = 'More of it that matches:';
  let left = total - core.length - head.length - 2;
  const lines: string[] = [];
  for (const x of rankHits(found, now)) {
    const l = `- (${x.path}) ${x.text.replace(/^(?:[-*]|\d+\.) /, '')}`;
    if (lines.length === HELPER_ENTRIES) break;
    if (l.length + 1 > left) continue;
    lines.push(l);
    left -= l.length + 1;
  }
  return [core, lines.length ? [head, ...lines].join('\n') : ''].filter(Boolean).join('\n\n');
}

/** What a bot's run is told of its memory file: its newest entries in MEM_BUDGET.bot characters. */
export function botDigest(text: string, file = ''): string {
  return fitNewest(text, MEM_BUDGET.bot, file);
}

/** How well a text fits the words searched for: 2 for each word of four letters or more in it, 1 for a shorter one. */
export function wordScore(text: string, words: string[]): number {
  const l = text.toLowerCase();
  return words.reduce((n, x) => n + (l.includes(x) ? (x.length >= 4 ? 2 : 1) : 0), 0);
}

/** The day a memory line was saved: its "_(YYYY-MM-DD" stamp, else the month a tasks/ or decisions/ file is named for. */
export function lineDate(rel: string, text: string): string | null {
  const stamp = /_\((\d{4}-\d{2}-\d{2})/.exec(text);
  if (stamp) return stamp[1];
  const m = /^(?:tasks|decisions)\/(\d{4}-\d{2})\.md$/.exec(rel);
  return m ? `${m[1]}-15` : null;
}

const HALF_LIFE_DAYS = 30;

/** Up to 1 point for a line saved today, half of it after 30 days; 0 for a line with no date. */
export function recencyBonus(date: string | null, now: Date): number {
  if (!date) return 0;
  const t = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(t)) return 0;
  const days = Math.max(0, (now.getTime() - t) / 86_400_000);
  return 0.5 ** (days / HALF_LIFE_DAYS);
}

export interface ScoredLine {
  path: string;
  text: string;
  score: number;
  /** A line of an entry a later withdrawal in its file names (memoryEdit.ts withdrawnLines). */
  withdrawn?: boolean;
}

/**
 * Best first by word score plus recency; lines of withdrawn entries after all the others (T-0393). With `taskMax`,
 * lines from tasks/ past the first `taskMax` come after every other file's lines, so a month of task summaries does
 * not fill an agent's top results.
 */
export function rankHits<T extends ScoredLine>(hits: T[], now: Date, taskMax?: number): T[] {
  const sorted = hits
    .map((h, i) => ({ h, i, w: h.score + recencyBonus(lineDate(h.path, h.text), now) }))
    .sort((a, b) => Number(!!a.h.withdrawn) - Number(!!b.h.withdrawn) || b.w - a.w || a.i - b.i)
    .map((x) => x.h);
  if (taskMax === undefined) return sorted;
  const head: T[] = [];
  const later: T[] = [];
  let tasks = 0;
  for (const h of sorted) {
    if (h.path.startsWith('tasks/') && ++tasks > taskMax) later.push(h);
    else head.push(h);
  }
  return [...head, ...later];
}

/** A file holds more than it should (T-0339): a core or a bot's file is then told by its newest entries only. */
export const overBudget = (chars: number, budget: number | null) => budget !== null && chars > budget;

/** "1,431/1,500": a file's characters against its budget, for the Memory view's list; null when it has none. */
export function budgetLabel(chars: number, budget: number | null): string | null {
  return budget === null ? null : `${chars.toLocaleString('en-US')}/${budget.toLocaleString('en-US')}`;
}
