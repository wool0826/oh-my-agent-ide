// What changed in memory since the Dispatcher's session was told of it (T-0670). Its prompt holds the core files and the
// index as they were when it began; a change (a card, an edit in the Memory view, a pull) goes with its next message as
// "[Memory updated]", not by a new session, which would send the whole conversation again (T-0393).
import { fileEntries } from './memoryEdit';
import { isCore, memoryIndex, type MemText } from './memoryTopics';

/** What a session was told: each core file's entries, and the index lines. */
export interface Told { cores: Record<string, string[]>; index: string[] }

export function toldOf(files: MemText[]): Told {
  const cores: Record<string, string[]> = {};
  for (const f of files) if (isCore(f.rel)) cores[f.rel] = fileEntries(f.text).map((e) => e.text);
  return { cores, index: memoryIndex(files) };
}

const minus = (a: string[], b: string[]) => a.filter((x) => !b.includes(x));
const names = (a: Told, b: Told) => [...new Set([...Object.keys(a.cores), ...Object.keys(b.cores)])].sort();

/**
 * `told` with a change the session made itself in it (its own remember or forget, which answered what it did). The index
 * is left out: the line of a file it made is told once, with the next message.
 */
export function absorb(told: Told, before: Told, after: Told): Told {
  const cores = { ...told.cores };
  for (const rel of names(before, after)) {
    const added = minus(after.cores[rel] ?? [], before.cores[rel] ?? []);
    const was = cores[rel] ?? [];
    cores[rel] = [...minus(was, minus(before.cores[rel] ?? [], after.cores[rel] ?? [])), ...minus(added, was)];
  }
  return { cores, index: told.index };
}

/** Lines a note holds at most; a larger change sends the whole digest once. */
export const MEMORY_NOTES_MAX = 20;

const said = (entry: string) => entry.replace(/^(?:[-*]|\d+\.) /, '');
const fileOf = (indexLine: string) => said(indexLine).split(': ')[0];

/**
 * The note for the next message: core entries and index lines that came or went, and `saved` (a card's entry that went
 * to a topic file, which no prompt holds); '' when there is nothing to tell. `digest` gives all of it, for a change too
 * large to list.
 */
export function memoryNote(was: Told, now: Told, saved: string[], digest: () => string): string {
  const lines = names(was, now).flatMap((rel) => {
    const a = was.cores[rel] ?? [], b = now.cores[rel] ?? [];
    return [...minus(a, b).map((x) => `- Taken out of ${rel}: ${said(x)}`), ...minus(b, a).map((x) => `- ${rel}: ${said(x)}`)];
  });
  const files = now.index.map(fileOf);
  lines.push(
    ...minus(was.index, now.index).map(fileOf).filter((x) => !files.includes(x)).map((x) => `- No longer in the index: ${x}`),
    ...minus(now.index, was.index).map((x) => `- Index: ${said(x)}`),
  );
  if (lines.length > MEMORY_NOTES_MAX) return `[Memory updated]\nThe whole digest as it is now, in place of the one you were given:\n${digest() || '(empty)'}`;
  const all = [...lines, ...saved.slice(-MEMORY_NOTES_MAX).map((x) => `- ${x}`)];
  return all.length ? `[Memory updated]\n${all.join('\n')}` : '';
}
