// What changed in memory since the Dispatcher's session was told of it (T-0670). Its prompt holds the core files and the
// index as they were when it began; a change (a card, an edit in the Memory view, a pull) goes with its next message as
// "[Memory updated]", not by a new session, which would send the whole conversation again (T-0393).
import { entryShown, fileEntries } from './memoryEdit';
import { isCore, isIndexed, memoryIndex, type MemText } from './memoryTopics';

type Entries = Record<string, string[]>;
/** What a session was told: each core file's entries, the index lines, and what the files in the index held then. */
export interface Told { cores: Entries; index: string[]; files: Entries }

export function toldOf(files: MemText[]): Told {
  const of = (kind: (rel: string) => boolean): Entries => Object.fromEntries(files.filter((f) => kind(f.rel)).map((f) => [f.rel, fileEntries(f.text).map((e) => e.text)]));
  return { cores: of(isCore), index: memoryIndex(files), files: of(isIndexed) };
}

const minus = (a: string[], b: string[]) => a.filter((x) => !b.includes(x));
const names = (a: Entries, b: Entries) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();

/** `told` with what differs between `before` and `after`. */
function merged(told: Entries, before: Entries, after: Entries): Entries {
  const out = { ...told };
  for (const rel of names(before, after)) {
    const added = minus(after[rel] ?? [], before[rel] ?? []);
    const taken = minus(before[rel] ?? [], after[rel] ?? []);
    if (!added.length && !taken.length) continue;
    const was = out[rel] ?? [];
    out[rel] = [...minus(was, taken), ...minus(added, was)];
  }
  return out;
}

/**
 * `told` with a change the session made itself in it (its own remember or forget, which answered what it did). The index
 * is left out: the line of a file it made is told once, with the next message.
 */
export function absorb(told: Told, before: Told, after: Told): Told {
  return { cores: merged(told.cores, before.cores, after.cores), index: told.index, files: merged(told.files, before.files, after.files) };
}

/** Lines a note holds at most; a larger change sends the whole digest once. */
export const MEMORY_NOTES_MAX = 20;

const said = (entry: string) => entry.replace(/^(?:[-*]|\d+\.) /, '');

/** Files of the index that changed in more than what `saved` says: the session may have read them. */
function changed(was: Told, now: Told, saved: string[]): string[] {
  const told = (rel: string, entry: string) => saved.some((s) => s.startsWith(`${rel}: `) && entryShown(s.slice(rel.length + 2)) === entryShown(entry));
  return Object.keys(now.files).filter((rel) => was.files[rel]?.length && now.files[rel].length
    && (minus(was.files[rel], now.files[rel]).length || minus(now.files[rel], was.files[rel]).some((x) => !told(rel, x)))).sort();
}

/**
 * The note for the next message: core entries that came, went or moved to a topic file, index lines that came or went, files of the index that changed, and
 * `saved` (a card's entry that went to a topic file, which no prompt holds); '' when there is nothing to tell.
 * `digest` gives all of the prompt's part, for a change too large to list.
 */
export function memoryNote(was: Told, now: Told, saved: string[], digest: () => string): string {
  const lines = names(was.cores, now.cores).flatMap((rel) => {
    const a = was.cores[rel] ?? [], b = now.cores[rel] ?? [];
    const to = (x: string) => Object.keys(now.files).find((f) => now.files[f].includes(x));
    return [...minus(a, b).map((x) => `- ${to(x) ? `Moved from ${rel} to ${to(x)}` : `Taken out of ${rel}`}: ${said(x)}`), ...minus(b, a).map((x) => `- ${rel}: ${said(x)}`)];
  });
  lines.push(
    // By the files: a long index folds a repository's lines into one, and its files are still there.
    ...Object.keys(was.files).filter((x) => was.files[x].length && !now.files[x]?.length).sort().map((x) => `- No longer in the index: ${x}`),
    ...minus(now.index, was.index).map((x) => `- Index: ${said(x)}`),
  );
  const behind = [...saved.slice(-MEMORY_NOTES_MAX).map((x) => `- ${x}`), ...changed(was, now, saved).map((x) => `- Changed: ${x}`)];
  const all = lines.length > MEMORY_NOTES_MAX
    ? [...behind, 'The whole digest as it is now, in place of the one you were given:', digest() || '(empty)']
    : [...lines, ...behind];
  return all.length ? `[Memory updated]\n${all.join('\n')}` : '';
}
