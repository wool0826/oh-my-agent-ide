// The move of the memory files from before topics (T-0670): each core file's entries go to the topic their words name
// (memoryTopics.ts autoTopic), the ones that must always hold stay. A hidden list, .moved.md, keeps a mark of each entry
// that went: another PC's older app still appends to the core files, and git's line-by-line merge then brings moved
// entries back into them, so what the list names is taken out of a core again after a pull. Pure: the files come in and
// the changed ones go out; main/memoryMove.ts reads, writes and checks.
import { appendEntry, entryShown, fileEntries, withdrawal, withdrawnLines, withoutEntries } from './memoryEdit';
import { autoTopic, isCore, isLesson, repoSlug, ruleFile, topicFile, topicHead, type MemText } from './memoryTopics';

/** Synced with the others; its name keeps it out of the Memory view, the index and search. */
export const MOVED_FILE = '.moved.md';
/** The list while the core files are being written: a move cut off there still knows what had gone. */
export const MOVING_FILE = '.moving.md';
const MOVED_HEAD = '# Moved entries\n\n';

/** A short, stable name of a text (main gives a sha). */
export type Hash = (text: string) => string;
const mark = (rel: string, entry: string, hash: Hash) => `- ${rel} ${hash(entry)}`;
const marks = (moved: string) => [...new Set(moved.split(/\r?\n/).filter((l) => l.startsWith('- ')))];

export interface MovePlan {
  /** Topic files with what goes into them, new or grown. Written first. */
  topics: MemText[];
  /** The core files without it. Written once every entry is seen in a file. */
  cores: MemText[];
  /** The list of moved entries, with the ones already on it. */
  moved: string;
}

/**
 * Where every entry of the core files goes. An entry of `keep` stays (what this PC's core files already held, when an
 * old remote joins); so does a withdrawal and the rule it names, which only say something side by side. An entry its
 * topic file has already, from a move that was cut off, is not written twice. A file made by hand with a name no
 * repository's file has ("my notes.md") is left alone: its topics would be another repository's.
 */
export function planMove(files: MemText[], moved: string, hash: Hash, keep: ReadonlySet<string> = new Set()): MovePlan {
  const topics = new Map<string, string>();
  const cores: MemText[] = [];
  const list = marks(moved);
  for (const f of files.filter((x) => isCore(x.rel))) {
    const { scope, repo } = ruleFile(f.rel)!;
    if (repo !== null && repoSlug(repo) !== repo) continue;
    const tied = withdrawnLines(f.text);
    const gone = new Set<string>();
    for (const e of fileEntries(f.text)) {
      if (keep.has(e.text) || withdrawal(e.text) || tied.has(e.start + 1)) continue;
      const topic = autoTopic(scope, entryShown(e.text), isLesson(e.text));
      if (topic === null) continue;
      gone.add(e.text);
      const path = topicFile(scope, repo, topic);
      const there = files.find((x) => x.rel.toLowerCase() === path.toLowerCase());
      const rel = there?.rel ?? path;
      const was = topics.get(rel) ?? there?.text ?? topicHead(scope, repo, topic);
      if (!fileEntries(was).some((x) => x.text === e.text)) topics.set(rel, appendEntry(was, e.text));
      const m = mark(f.rel, e.text, hash);
      if (!list.includes(m)) list.push(m);
    }
    if (gone.size) cores.push({ rel: f.rel, text: withoutEntries(f.text, (x) => gone.has(x)) });
  }
  return { topics: [...topics].map(([rel, text]) => ({ rel, text })), cores, moved: movedText(list) };
}

const movedText = (list: string[]) => `${MOVED_HEAD}${list.map((l) => `${l}\n`).join('')}`;

const scopeOf = (rel: string) => { const r = ruleFile(rel); return r ? `${r.scope} ${r.repo?.toLowerCase() ?? ''}` : rel; };

/** Entries of `before` that no file of the same scope has in `after`, word for word. */
export function lostEntries(before: MemText[], after: MemText[]): string[] {
  const has = new Set(after.flatMap((f) => fileEntries(f.text).map((e) => `${scopeOf(f.rel)}\n${e.text}`)));
  return before.flatMap((f) => fileEntries(f.text).map((e) => e.text).filter((x) => !has.has(`${scopeOf(f.rel)}\n${x}`)));
}

/** Files with changed ones in their place, and new ones added. */
export const withFiles = (files: MemText[], changed: MemText[]): MemText[] => [...files.filter((f) => !changed.some((c) => c.rel === f.rel)), ...changed];

/**
 * The files a pull has to be cleaned up in: moved entries back in a core, and an entry two PCs both wrote to a file. A
 * moved entry goes only when a topic file has it: a merge can bring back the mark of one that was put into the core
 * again, where it is the only copy.
 */
export function afterPull(files: MemText[], moved: string, hash: Hash): MemText[] {
  const list = new Set(marks(moved));
  const held = new Set(files.filter((f) => ruleFile(f.rel) && !isCore(f.rel)).flatMap((f) => fileEntries(f.text).map((e) => `${scopeOf(f.rel)}\n${e.text}`)));
  return files.filter((f) => ruleFile(f.rel)).flatMap((f) => {
    const seen = new Set<string>();
    const repeats = new Set<number>();
    const back = isCore(f.rel);
    fileEntries(f.text).forEach((e, i) => {
      if (seen.has(e.text) || (back && list.has(mark(f.rel, e.text, hash)) && held.has(`${scopeOf(f.rel)}\n${e.text}`))) repeats.add(i);
      seen.add(e.text);
    });
    if (!repeats.size) return [];
    // Entries are visited last to first.
    let i = fileEntries(f.text).length;
    return [{ rel: f.rel, text: withoutEntries(f.text, () => repeats.has(--i)) }];
  });
}

/** The list once a core file is written: what the user or the Dispatcher put back into it is no longer moved. */
export function putBack(moved: string, core: MemText, hash: Hash): string {
  const here = new Set(fileEntries(core.text).map((e) => mark(core.rel, e.text, hash)));
  const list = marks(moved);
  const left = list.filter((l) => !here.has(l));
  return left.length === list.length ? moved : movedText(left);
}
