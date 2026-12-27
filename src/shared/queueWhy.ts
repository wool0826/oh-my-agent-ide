// Why a queued or blocked task waits, and what starts it, in one short phrase each.
// The Worker view's "Waiting" card and the sidebar queue row's tooltip show it; the row itself and the Worker list
// show the short form (queueLine). Built only from the app state.

import { taskRef, type Say } from './askWhy';
import { isLocalRepo } from './localRepo';
import { afterDependency, hasOpenPr, isHeld, isQueued } from './queue';
import { loopWait, type LoopGate } from './loops';
import { canStart, queueOrder, slotsUsed, waitsForSlot } from './slots';
import type { AccountView, Repo, Task } from './types';
import { freeAt } from './usage';
import { allPaused, isPaused, pauseEnd } from './accountPause';
import { pinWait } from './accountPin';
import { isUsageHeld } from './usageHold';

export interface QueueCtx {
  tasks: Task[];
  accounts: (Pick<AccountView, 'label' | 'limitedUntil'> & Partial<Pick<AccountView, 'id' | 'paused' | 'pausedUntil'>>)[];
  maxWorkers: number;
  /** The loops, which hold their tasks back while paused and keep one slot free (T-0686). */
  loops?: readonly LoopGate[];
  /** Tells a local-only repository's task, which is merged without a PR (T-0601). */
  repos?: readonly Pick<Repo, 'name' | 'local'>[];
  /** Formats a reset time for the reader (the renderer's clock time). */
  time: (ms: number) => string;
  now?: number;
}

export interface QueueWhy {
  /** Why it waits. */
  why: string;
  /** What starts it. */
  starts: string;
  /** It will never start: the task it waits for failed, was cancelled, or its PR was closed (decision 92). */
  cancelled: boolean;
  /** It finished once and was queued again (review or CI fixes, a follow-up): what cancelling keeps. */
  again: string | null;
}

/** Its place among the tasks waiting for a slot, the longest waiting first; null when it does not wait for one. */
export function queuePlace(tasks: Task[], id: string): { pos: number; total: number } | null {
  const line = queueOrder(tasks, 'slot');
  const i = line.findIndex((x) => x.id === id);
  return i < 0 ? null : { pos: i + 1, total: line.length };
}

/** A code task of a local-only repository: what waits for it waits for its branch's merge, not a PR's (T-0601). */
function mergesLocally(dep: Task, ctx: QueueCtx): boolean {
  return dep.kind === 'code' && !dep.prUrl && (dep.toMerge !== undefined || !!dep.mergeCommit || isLocalRepo(ctx.repos?.find((r) => r.name === dep.repo) ?? null));
}

const prNo = (url: string | null) => url?.match(/\/pull\/(\d+)/)?.[1] ?? '';

/** Null for a task that does not wait in the queue. */
export function queueWhy(say: Say, task: Task, ctx: QueueCtx): QueueWhy | null {
  if (!isQueued(task)) return null;
  const now = ctx.now ?? Date.now();
  const again = task.finishedAt
    ? hasOpenPr(task) ? say('q.againPr', { n: prNo(task.prUrl) }) : say('q.again')
    : null;

  // Held for the user's go (T-0400); one whose dependency can no longer come shows that instead, as cancelled.
  if (isHeld(task)) {
    const depId = task.status === 'blocked' ? task.afterTaskId ?? '' : '';
    const next = depId ? afterDependency(ctx.tasks.find((x) => x.id === depId)) : 'start';
    // Scheduled (T-0484): held until its start time, which it shows.
    const time = task.startAt ? ctx.time(Date.parse(task.startAt)) : null;
    if (next !== 'cancel' && time) return { why: say('q.schedWhy', { time }), starts: next === 'wait' ? say('q.schedAfter', { time, id: depId }) : say('q.schedStarts', { time }), cancelled: false, again };
    if (next !== 'cancel') return { why: say('q.heldWhy'), starts: next === 'wait' ? say('q.heldAfter', { id: depId }) : say('q.heldStarts'), cancelled: false, again };
  }

  if (task.status === 'blocked') {
    const depId = task.afterTaskId ?? '';
    const dep = ctx.tasks.find((x) => x.id === depId) ?? null;
    const why = say('q.afterWhy', { dep: dep ? taskRef(dep) : depId });
    const cancelled = (starts: string) => ({ why, starts, cancelled: true, again });
    const next = afterDependency(dep);
    if (next === 'cancel') return cancelled(say('q.afterCancel', { id: dep?.id ?? depId }));
    const local = !!dep && mergesLocally(dep, ctx);
    if (next === 'start') {
      const starts = dep?.prUrl ? say('q.afterMerged', { n: prNo(dep.prUrl) }) : say(!local ? 'q.afterDone' : dep.mergeCommit ? 'q.afterLocalMerged' : 'q.afterNothing', { id: depId });
      return { why, starts, cancelled: false, again };
    }
    if (dep && hasOpenPr(dep)) return { why, starts: say('q.afterPr', { n: prNo(dep.prUrl) }), cancelled: false, again };
    if (local) return { why, starts: say(dep.toMerge ? 'q.afterToMerge' : 'q.afterLocal', { id: depId }), cancelled: false, again };
    return { why, starts: say('q.afterNoPr', { id: depId }), cancelled: false, again };
  }

  const loop = loopHold(task, ctx);
  if (loop) return { why: say(loop === 'paused' ? 'q.loopPausedWhy' : 'q.loopSlotWhy'), starts: say(loop === 'paused' ? 'q.loopPausedStarts' : 'q.loopSlotStarts'), cancelled: false, again };

  if (waitsForSlot(task)) {
    const n = slotsUsed(ctx.tasks);
    // The same test fillSlots makes picks both sentences: its Worker already holds a slot, or one is free.
    if (canStart(ctx.tasks, task.workerId ?? task.id, ctx.maxWorkers)) return { why: say('q.slotFreeWhy', { n, max: ctx.maxWorkers }), starts: say('q.slotFree'), cancelled: false, again };
    const place = queuePlace(ctx.tasks, task.id) ?? { pos: 1, total: 1 };
    return { why: say('q.slotWhy', { n, max: ctx.maxWorkers }), starts: say('q.slotStarts', place), cancelled: false, again };
  }

  // Held near the usage limit (T-0579): the earliest reset starts it, or the forecast clearing.
  if (isUsageHeld(task)) return { why: say('q.nearWhy'), starts: say('q.nearStarts', { time: ctx.time(Date.parse(task.usageHold!)) }), cancelled: false, again };

  // Pinned to one account (T-0334): only that account starts it.
  const pin = pinnedOn(task, ctx, now);
  if (pin) {
    const account = pin.label;
    const w = pin.wait;
    if (!w || (w.kind === 'limit' && w.at === null)) {
      const slot = canStart(ctx.tasks, task.workerId ?? task.id, ctx.maxWorkers);
      return { why: say('q.pinWhy', { account }), starts: say(slot ? 'q.limitReset' : 'q.limitResetSlot', { max: ctx.maxWorkers }), cancelled: false, again };
    }
    if (w.kind === 'off') return { why: say('q.pinOffWhy', { account }), starts: say('q.pinOffStarts', { account }), cancelled: false, again };
    if (w.kind === 'pause') return { why: say('q.pinOffWhy', { account }), starts: say('q.pauseStarts', { account, time: ctx.time(w.at!) }), cancelled: false, again };
    return { why: say('q.pinLimitWhy', { account }), starts: say('q.limitStarts', { account, time: ctx.time(w.at!) }), cancelled: false, again };
  }

  // Paused for a usage limit, or with every account switched off: it goes on when the first account can take it.
  const why = say(allPaused(ctx.accounts, now) ? 'q.offWhy' : 'q.limitWhy');
  // The same rule as nextFreeAt (shared/usage.ts): only when every account is held or off does it wait.
  const ends = ctx.accounts.map((a) => freeAt(a, now));
  if (!ends.length || ends.some((e) => !(e > now))) {
    // Going on needs a slot like any other resume (workers.ts retryQueued).
    const slot = canStart(ctx.tasks, task.workerId ?? task.id, ctx.maxWorkers);
    return { why, starts: say(slot ? 'q.limitReset' : 'q.limitResetSlot', { max: ctx.maxWorkers }), cancelled: false, again };
  }
  const at = Math.min(...ends);
  if (!Number.isFinite(at)) return { why, starts: say('q.offStarts'), cancelled: false, again };
  const first = ctx.accounts[ends.indexOf(at)];
  return { why, starts: say(backOn(first, at, now) ? 'q.pauseStarts' : 'q.limitStarts', { account: first.label, time: ctx.time(at) }), cancelled: false, again };
}

/** Its loop holds it: paused, or a slot is free but kept for the user's own work. With no slot free it waits as any task. */
function loopHold(task: Task, ctx: QueueCtx) {
  const wait = loopWait(task, ctx.loops ?? [], ctx.tasks, ctx.maxWorkers);
  return wait === 'slot' && !(waitsForSlot(task) && canStart(ctx.tasks, task.workerId ?? task.id, ctx.maxWorkers)) ? null : wait;
}

/**
 * The account a task pinned to one (T-0334) waits for, with why it cannot take it now (null: it can). Null for a task
 * any account can take, or one whose account is gone (the main process fails it).
 */
function pinnedOn(task: Task, ctx: QueueCtx, now: number) {
  if (!task.account) return null;
  const a = ctx.accounts.find((x) => x.id === task.account);
  return a ? { label: a.label, wait: pinWait(a, task.model, now) } : null;
}

/** The account comes back at `at` because its hour off ends then, not a usage limit. */
function backOn(a: QueueCtx['accounts'][number], at: number, now: number) {
  return isPaused(a, now) && pauseEnd(a, now) === at;
}

/** Both phrases on one line, for a tooltip. */
export function queueWhyText(q: QueueWhy): string {
  return [q.why, q.starts, q.again].filter(Boolean).join(' · ');
}

export interface QueueLine {
  /** Its place among the tasks waiting for a slot (1 is next); null when something else holds it (a merge, a usage limit). */
  pos: number | null;
  /** What starts it, in a few words: "next, when a slot frees", "starts when PR #7 merges". */
  text: string;
  /** It will never start (decision 92). */
  cancelled: boolean;
}

/** English ordinals for the place in line: 2nd, 3rd, 11th. */
export function ordinal(n: number): string {
  const t = n % 100;
  const s = t >= 11 && t <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
  return `${n}${s}`;
}

/** The queue row's second line and its place number. Null for a task that does not wait in the queue. */
export function queueLine(say: Say, task: Task, ctx: QueueCtx): QueueLine | null {
  if (!isQueued(task)) return null;
  const now = ctx.now ?? Date.now();
  const soon = (pos: number | null): QueueLine => ({ pos, text: say('ql.soon'), cancelled: false });

  if (isHeld(task)) {
    const depId = task.status === 'blocked' ? task.afterTaskId ?? '' : '';
    const next = depId ? afterDependency(ctx.tasks.find((x) => x.id === depId)) : 'start';
    const time = task.startAt ? ctx.time(Date.parse(task.startAt)) : null;
    if (next === 'wait') return { pos: null, text: time ? say('ql.schedAfter', { time, id: depId }) : say('ql.heldAfter', { id: depId }), cancelled: false };
    if (next === 'start') return { pos: null, text: time ? say('ql.sched', { time }) : say('ql.held'), cancelled: false };
  }

  if (task.status === 'blocked') {
    const depId = task.afterTaskId ?? '';
    const dep = ctx.tasks.find((x) => x.id === depId) ?? null;
    const next = afterDependency(dep);
    if (next === 'cancel') return { pos: null, text: say('ql.cancelled', { id: dep?.id ?? depId }), cancelled: true };
    if (next === 'start') return soon(null);
    if (dep && hasOpenPr(dep)) return { pos: null, text: say('ql.afterPr', { n: prNo(dep.prUrl) }), cancelled: false };
    return { pos: null, text: say(dep?.toMerge && mergesLocally(dep, ctx) ? 'ql.afterMerge' : 'ql.afterTask', { id: depId }), cancelled: false };
  }

  const loop = loopHold(task, ctx);
  if (loop) return { pos: null, text: say(loop === 'paused' ? 'ql.loopPaused' : 'ql.loopSlot'), cancelled: false };

  if (waitsForSlot(task)) {
    // No place when the task is not among ctx.tasks: it is shown as held, never as a second "next".
    const pos = queuePlace(ctx.tasks, task.id)?.pos ?? null;
    if (canStart(ctx.tasks, task.workerId ?? task.id, ctx.maxWorkers)) return soon(pos);
    return { pos, text: pos === null || pos === 1 ? say('ql.next') : say('ql.place', { pos, ord: ordinal(pos) }), cancelled: false };
  }

  if (isUsageHeld(task)) return { pos: null, text: say('ql.near', { time: ctx.time(Date.parse(task.usageHold!)) }), cancelled: false };

  const pin = pinnedOn(task, ctx, now);
  if (pin) {
    const account = pin.label;
    const w = pin.wait;
    if (w?.kind === 'off') return { pos: null, text: say('ql.pinOff', { account }), cancelled: false };
    if (w?.at) return { pos: null, text: say(w.kind === 'pause' ? 'ql.pause' : 'ql.limit', { account, time: ctx.time(w.at) }), cancelled: false };
    return canStart(ctx.tasks, task.workerId ?? task.id, ctx.maxWorkers) ? soon(null) : { pos: null, text: say('ql.limitSlot'), cancelled: false };
  }

  const ends = ctx.accounts.map((a) => freeAt(a, now));
  if (!ends.length || ends.some((e) => !(e > now))) {
    return canStart(ctx.tasks, task.workerId ?? task.id, ctx.maxWorkers) ? soon(null) : { pos: null, text: say('ql.limitSlot'), cancelled: false };
  }
  const at = Math.min(...ends);
  if (!Number.isFinite(at)) return { pos: null, text: say('ql.off'), cancelled: false };
  const first = ctx.accounts[ends.indexOf(at)];
  return { pos: null, text: say(backOn(first, at, now) ? 'ql.pause' : 'ql.limit', { account: first.label, time: ctx.time(at) }), cancelled: false };
}
