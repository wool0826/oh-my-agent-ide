// How much of each memory file goes into a prompt, and how recall ranks memory lines (decision 293).

/**
 * Characters of preferences.md and of each repos/<repo>.md the Dispatcher's digest takes at most, and of a bot's
 * bots/<name>.md its run is told (T-0319).
 */
export const MEM_BUDGET = { preference: 2500, repo: 1200, bot: 1500 } as const;
/** The short digest in a Worker's prompt: its repository's note and the preferences. */
export const WORKER_DIGEST = { total: 1500, preference: 900, repo: 600 } as const;
/** Lines from tasks/ among an agent's recall results before the other files' lines. */
export const TASK_HITS_MAX = 3;
/** Below this, a part is left out rather than cut to a title and "…". */
const MIN_PART = 120;
const MORE = '…';

/** Characters of the file a digest takes at most; null when no digest holds it (recall still finds its lines). */
export function memoryBudget(rel: string): number | null {
  if (rel === 'preferences.md') return MEM_BUDGET.preference;
  if (/^repos\/[^/]+\.md$/.test(rel)) return MEM_BUDGET.repo;
  // A bot's file, not one kept from a removed bot (bots/<name>.<date>.md).
  if (/^bots\/[a-z0-9-]+\.md$/.test(rel)) return MEM_BUDGET.bot;
  return null;
}

/** preferences.md and repos/<repo>.md: the files in the Dispatcher's digest, which the Memory view's Tidy works on (T-0393). */
export function inDigest(rel: string): boolean {
  return rel === 'preferences.md' || /^repos\/[^/]+\.md$/.test(rel);
}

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
 * are last and the oldest go first; "…" after the title marks what was left out (recall still finds it).
 */
export function fitNewest(text: string, max: number): string {
  const all = text.replace(/\r\n/g, '\n').trim();
  if (all.length <= max) return all;
  const { head, items } = blocks(all);
  const kept: string[] = [];
  let used = (head ? head.length + 1 : 0) + MORE.length + 1;
  for (let k = items.length - 1; k >= 0; k--) {
    if (used + items[k].length + 1 > max) break;
    kept.unshift(items[k]);
    used += items[k].length + 1;
  }
  // Not even the newest entry fits whole: its start, cut.
  if (!kept.length && items.length) kept.push(items[items.length - 1].slice(0, Math.max(0, max - used - MORE.length)) + MORE);
  return [head, MORE, ...kept].filter(Boolean).join('\n').slice(0, max);
}

export interface DigestPart { text: string; budget: number }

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
  return texts.map((t, i) => (give[i] >= need[i] ? t : give[i] < MIN_PART ? '' : fitNewest(t, give[i])));
}

export interface MemoryText { text: string; updatedAt: string }

/** The Dispatcher's digest: the preferences, then the repository notes most recently changed first. */
export function dispatcherDigest(prefs: string, repos: MemoryText[], total: number): string {
  const notes = [...repos].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return fitParts([{ text: prefs, budget: MEM_BUDGET.preference }, ...notes.map((r) => ({ text: r.text, budget: MEM_BUDGET.repo }))], total)
    .filter(Boolean).join('\n\n');
}

/** What a bot's run is told of its memory file: its newest entries in MEM_BUDGET.bot characters. */
export function botDigest(text: string): string {
  return fitNewest(text, MEM_BUDGET.bot);
}

/** A Worker's digest: the preferences and its repository's note, in WORKER_DIGEST.total characters at most. */
export function workerDigest(prefs: string, repoNote: string): string {
  return fitParts([{ text: prefs, budget: WORKER_DIGEST.preference }, { text: repoNote, budget: WORKER_DIGEST.repo }], WORKER_DIGEST.total)
    .filter(Boolean).join('\n\n');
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

/** A file holds more than its digest takes (T-0339): only its newest entries are told, the rest only found by recall. */
export const overBudget = (chars: number, budget: number | null) => budget !== null && chars > budget;

/** "2,431/2,500": a file's characters against its digest budget, for the Memory view's list; null when it has none. */
export function budgetLabel(chars: number, budget: number | null): string | null {
  return budget === null ? null : `${chars.toLocaleString('en-US')}/${budget.toLocaleString('en-US')}`;
}
