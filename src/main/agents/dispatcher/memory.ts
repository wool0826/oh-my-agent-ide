// What the Dispatcher's running session knows of memory, and the note that keeps it up to date (T-0670). The rules are in
// shared/memoryNews.ts.

import { memoryDigest, memoryTold } from '../../memory';
import { absorb, memoryNote } from '../../../shared/memoryNews';
import { isCore } from '../../../shared/memoryTopics';
import type { Dispatcher } from '../dispatcher';

/** A session starts: its system prompt holds memory as it is now. */
export function memoryRead(disp: Dispatcher) {
  disp.told = memoryTold();
  disp.memNotes = [];
}

/** An entry saved by a card: one in a core file shows by itself, one in a topic file is in no prompt and is named. */
export function memorySaved(disp: Dispatcher, file: string, entry: string) {
  if (!isCore(file)) disp.memNotes.push(`${file}: ${entry}`);
}

/** A change the session makes itself: its tool answers what it did, so the next message does not tell it again. */
export function ownMemory<T>(disp: Dispatcher, change: () => T): T {
  if (!disp.told) return change();
  const before = memoryTold();
  const r = change();
  disp.told = absorb(disp.told, before, memoryTold());
  return r;
}

/** What changed since the session was told, for its next message; '' when nothing did. */
export function memoryNews(disp: Dispatcher): string {
  const now = memoryTold();
  const note = memoryNote(disp.told ?? now, now, disp.memNotes, memoryDigest);
  disp.told = now;
  disp.memNotes = [];
  return note;
}
