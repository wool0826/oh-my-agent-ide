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

type Left = MergeQueueLeft | 'nothing';

/** Why a task left the merge queue with nothing for anybody to do: its Worker is in a turn, or it is merged already. */
const SETTLED: ReadonlySet<Left> = new Set<Left>(['worker', 'nothing']);

/** What a Worker mends, once it is handed over: until then, and when it never is, the line stays. */
const MENDED: ReadonlySet<Left> = new Set<Left>(['conflict', 'tests', 'build', 'ciFailed', 'changes']);

/** A Worker got it: the record that follows such a line. */
export const HANDED: ReadonlySet<EvKind> = new Set<EvKind>(['conflict', 'ci', 'review']);

/** The reasons by the words of a line saved before `ChatEv.why` was kept. */
let notes: Map<string, Left> | null = null;
function whyOf(e: ChatEv): Left | undefined {
  notes ??= new Map<string, Left>(LANGS.flatMap((l) => [...[...MENDED, 'worker' as const].map((w): [string, Left] => [tr(l, leftKey(w as MergeQueueLeft)), w]), [tr(l, 'ev.queueNothingNote'), 'nothing'] as [string, Left]]));
  return e.why ?? notes.get(e.note ?? '');
}

/** Whether a Worker mends what stopped a merge, once it is handed over. */
export const mendable = (why: Left | undefined): boolean => !!why && MENDED.has(why);
export const mends = (e: ChatEv): boolean => mendable(whyOf(e));

/** The same task, or another of its Worker's on the same PR. */
const same = (a: ChatEv, b: ChatEv) => (!!a.task && a.task === b.task) || (!!a.pr && a.pr === b.pr && a.worker === b.worker);

/** The lines the chat draws, of `items` in time order up to the newest. */
export function drawnLines<T extends { ev?: ChatEv }>(items: readonly T[]): T[] {
  const out: T[] = [];
  let handed: ChatEv[] = [];
  for (let i = items.length - 1; i >= 0; i--) {
    const e = items[i].ev;
    if (e?.k === 'queueLeft') {
      const why = whyOf(e);
      const taken = handed.some((h) => same(h, e));
      // A hand-over answers the one time it left before it, not the times before that.
      if (taken) handed = handed.filter((h) => !same(h, e));
      if (why && (SETTLED.has(why) || (taken && MENDED.has(why)))) continue;
    } else if (e && INTERNAL.has(e.k)) {
      if (HANDED.has(e.k)) handed.push(e);
      continue;
    }
    out.push(items[i]);
  }
  return out.reverse();
}

/** The line to go to for `id`: itself, or, for one left out, the next one the chat draws, else the one before. */
export function nearestShown<T extends { id: string; ev?: ChatEv }>(items: readonly T[], id: string): string {
  const i = items.findIndex((c) => c.id === id);
  const drawn = new Set(drawnLines(items));
  if (i < 0 || drawn.has(items[i])) return id;
  return (items.slice(i).find((c) => drawn.has(c)) ?? items.slice(0, i).reverse().find((c) => drawn.has(c)))?.id ?? id;
}
