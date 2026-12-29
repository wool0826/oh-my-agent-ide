// A loop's work in the Today view (T-0770, option A of T-0769): a day's work split into the user's own topics and one
// section a loop, and a loop split by day and round. Each task of the day is in one of the two, so the day's totals
// are those of dayDigest (shared/today.ts). What a day or a round cost is known by day since T-0770; before that a
// task's whole cost stands on the day it ended and the Dispatcher's own turns are part of the loop's total only.
import { dayDigest, dayKey, dayOfIso, rowsOf, taskDays, type Digest, type Topic } from './today';
import type { LoopCard, LoopNote, LoopView, Task } from './types';

type Named = Pick<LoopView, 'id' | 'title'>;

/** The loop and round a task is of, also one the user picked after the loop was over; null: the user's own work. */
export function loopMarkOf(x: Task): { id: string; round: number; pick: boolean } | null {
  if (x.loop) return { id: x.loop.id, round: x.loop.round, pick: !!x.loop.pick };
  return x.loopPick ? { ...x.loopPick, pick: true } : null;
}

const keyOf = (id: string) => `l:${id}`;
const isLoop = (t: Topic) => t.key.startsWith('l:');

/** The day's digest with each loop's tasks in a section of its own. A task whose loop is gone is the user's own. */
export function dayWork(tasks: readonly Task[], day: string, now: Date, loops: readonly Named[]): Digest {
  const byId = new Map(loops.map((l) => [l.id, l]));
  const d = dayDigest(tasks, day, now, (x) => {
    const l = byId.get(loopMarkOf(x)?.id ?? '');
    return l ? { key: keyOf(l.id), name: l.title, labelled: false } : null;
  });
  if (day === dayKey(now) || !d.topics.some(isLoop)) return d;
  // An earlier day: a summary written when the loops' tasks were still in the topics stands, and no pass starts for the split.
  const before = dayDigest(tasks, day, now).topics;
  const same = (a: Topic, b: Topic) => a.tasks.length === b.tasks.length && a.tasks.every((x) => b.tasks.includes(x));
  const topics = d.topics.map((t): Topic => {
    const was = before.find((b) => (isLoop(t) ? same(b, t) : b.key === t.key && !same(b, t)));
    return { ...t, ...(was ? { was } : {}), ...(isLoop(t) ? { settled: true } : {}) };
  });
  return { ...d, topics };
}

/** The digest without the loops' sections: what the topic cards are made of. */
export const ownWork = (d: Digest): Digest => ({ ...d, topics: d.topics.filter((t) => !isLoop(t)) });

/** Dollars added to a day's. */
export const addOnDay = (kept: Record<string, number> | undefined, day: string, usd: number): Record<string, number> => ({ ...kept, [day]: (kept?.[day] ?? 0) + usd });

/** What a loop's task cost on a day: as kept by day; what was spent before that was kept, on the first day it counts for. */
export function usdOn(x: Task, day: string, now: Date): number {
  const rest = (x.spend?.costUsd ?? 0) - Object.values(x.spendDays ?? {}).reduce((n, v) => n + v, 0);
  return (x.spendDays?.[day] ?? 0) + (rest > 0 && taskDays(x, now)[0] === day ? rest : 0);
}

/** A round's part of the day. */
export interface LoopPart {
  round: LoopView['rounds'][number];
  /** It has something on the day itself: tasks, a card that waits, or what it turned down or left out. */
  here: boolean;
  /** Its tasks of the day, newest first, those in progress and still to start too. */
  tasks: Task[];
  /** Its cards that wait for the user (today only). */
  waiting: LoopCard[];
  /** What it did not do, on the day it ended. */
  rejected: LoopNote[];
  skipped: LoopNote[];
  usd: number;
  /** Its other tasks by the day they are on, oldest first; `n` 0: a round without tasks, by the day it ended. */
  away: { day: string; n: number }[];
}

/** A loop's part of a day. */
export interface DayLoop {
  loop: LoopView;
  /** Its section of the digest, for its summary; null when only cards or notes of it are on the day. */
  topic: Topic | null;
  parts: LoopPart[];
  tasks: Task[];
  /** Its tasks on every day. */
  total: number;
  /** It goes over several days. */
  split: boolean;
  rejected: number;
  skipped: number;
  /** What it cost on the day, and in all. */
  usd: number;
  totalUsd: number;
}

/** The loops of a day (of dayWork), those not over first, then the newest first. */
export function dayLoops(d: Digest, loops: readonly LoopView[], tasks: readonly Task[], now: Date): DayLoop[] {
  const today = dayKey(now);
  const live = (l: LoopView) => l.state !== 'ended';
  return loops.map((l): DayLoop => {
    const topic = d.topics.find((t) => t.key === keyOf(l.id)) ?? null;
    const mine = topic ? rowsOf(topic) : [];
    // Stopped and cancelled tasks are on no day, as in the topics.
    const all = tasks.filter((x) => loopMarkOf(x)?.id === l.id).map((x) => ({ x, round: loopMarkOf(x)!.round, days: taskDays(x, now) })).filter((v) => v.days.length);
    const end = l.endedAt ? dayOfIso(l.endedAt)! : today;
    const split = new Set([dayOfIso(l.createdAt), end, ...all.flatMap((v) => v.days)]).size > 1;
    // Also of tasks that are on no day (stopped, cancelled); one linked after the loop was over is not the loop's own cost.
    const spent = (round: LoopPart['round']) => tasks.reduce((n, x) => n + (x.loop?.id === l.id && x.loop.round === round.n ? usdOn(x, d.day, now) : 0), round.turnUsd?.[d.day] ?? 0);
    const every = l.rounds.map((round): LoopPart => {
      const own = all.filter((v) => v.round === round.n);
      const here = own.filter((v) => mine.includes(v.x));
      const over = round.endedAt ? dayOfIso(round.endedAt)! : end;
      const notes = (round.rejected?.length ?? 0) + (round.skipped?.length ?? 0) > 0;
      // The card of a loop long over does not bring it into every day after it.
      const waiting = d.day === today && (here.length || end === today) ? l.waiting.filter((c) => c.round === round.n) : [];
      const away = new Map<string, number>();
      for (const v of own) if (!here.includes(v)) { const day = v.days[v.days.length - 1]!; away.set(day, (away.get(day) ?? 0) + 1); }
      if (!own.length && notes && over !== d.day) away.set(over, 0);
      return {
        round, waiting, here: here.length > 0 || waiting.length > 0 || (notes && over === d.day),
        tasks: mine.filter((x) => here.some((v) => v.x === x)),
        rejected: over === d.day ? round.rejected ?? [] : [], skipped: over === d.day ? round.skipped ?? [] : [],
        usd: split ? spent(round) : Object.values(round.turnUsd ?? {}).reduce((n, v) => n + v, round.usd),
        away: [...away].map(([day, n]) => ({ day, n })).sort((a, b) => a.day.localeCompare(b.day)),
      };
    });
    const parts = every.filter((p) => p.here || p.away.length);
    return {
      loop: l, topic, parts, split, total: all.length, tasks: mine,
      rejected: parts.reduce((n, p) => n + p.rejected.length, 0), skipped: parts.reduce((n, p) => n + p.skipped.length, 0),
      usd: split ? every.reduce((n, p) => n + p.usd, 0) : l.usd, totalUsd: l.usd,
    };
  }).filter((x) => x.parts.some((p) => p.here))
    .sort((a, b) => Number(live(b.loop)) - Number(live(a.loop)) || b.loop.createdAt.localeCompare(a.loop.createdAt));
}
