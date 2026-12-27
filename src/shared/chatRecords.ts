// Which chat lines are records between the app and its Workers (T-0694). They are kept with the chat, in the Worker's log
// and in the memory view; the thread does not draw them. What the user has to act on or hear of stays.

import type { ChatEv, EvKind } from './chatEvents';
import { LANGS, tr } from './i18n';
import { leftKey } from './mergeQueue';
import type { MergeQueueLeft } from './types';

const INTERNAL: ReadonlySet<EvKind> = new Set<EvKind>([
  // Said to a Worker, or by one to the Dispatcher.
  'amended', 'asked', 'answered', 'request', 'blocked', 'comment', 'stalled', 'uiOverlap',
  // Handed to the Worker, which is at work on it.
  'review', 'ci', 'conflict',
  // The Dispatcher's own session and memory.
  'memory', 'compacted', 'newChat', 'cleared', 'resumed', 'dStopped',
]);

/** Why a task left the merge queue with somebody at work on it: its Worker, or a question of its own. */
const HANDLED: readonly MergeQueueLeft[] = ['conflict', 'tests', 'build', 'ciFailed', 'changes', 'worker'];

/** The same reasons as the words of a line saved before `ChatEv.why` was kept. */
let notes: Set<string> | null = null;
const handledNotes = () => (notes ??= new Set(LANGS.flatMap((l) => [...HANDLED.map((w) => tr(l, leftKey(w))), tr(l, 'ev.queueNothingNote')])));

/** A line the chat leaves out. */
export function internalRecord(c: { ev?: ChatEv }): boolean {
  const e = c.ev;
  if (!e) return false;
  if (e.k !== 'queueLeft') return INTERNAL.has(e.k);
  return e.why ? e.why === 'nothing' || HANDLED.includes(e.why) : handledNotes().has(e.note ?? '');
}

/** The line to go to for `id`: itself, or, for one left out, the next one the chat draws, else the one before. */
export function nearestShown<T extends { id: string; ev?: ChatEv }>(items: readonly T[], id: string): string {
  const i = items.findIndex((c) => c.id === id);
  if (i < 0 || !internalRecord(items[i])) return id;
  return (items.slice(i).find((c) => !internalRecord(c)) ?? items.slice(0, i).reverse().find((c) => !internalRecord(c)))?.id ?? id;
}
