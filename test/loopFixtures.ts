// A loop and its tasks for the tests of loops (T-0686).

import { newLoop } from '../src/shared/loops';
import type { Loop, LoopAuto, LoopLimits, Task } from '../src/shared/types';

export const NOW = '2026-12-27T12:00:00.000Z';
export const MERGED: Partial<Task> = { status: 'done', prUrl: 'https://github.com/o/r/pull/1', prState: 'MERGED' };

export function freshLoop(x: { repo?: string; steps?: string[]; limits?: LoopLimits } = {}): LoopAuto {
  return newLoop({ id: 'loop-a', repo: x.repo ?? 'demo', steps: x.steps ?? ['Improve it'], limits: x.limits ?? { rounds: 5 }, now: NOW });
}

/** Its first message answered, with `patch` over the loop. */
export function afterStart(a: LoopAuto, patch: Partial<Loop> = {}): LoopAuto {
  Object.assign(a.loop, { turn: 'done' }, patch);
  return a;
}

export function loopTask(id: string, patch: Partial<Task> = {}, round = 1): Task {
  return {
    id, title: `title ${id}`, prompt: 'do it', kind: 'code', repo: 'demo', workerId: 'W-1', status: 'running',
    branch: null, prUrl: null, prState: null, summary: null, files: [],
    createdAt: NOW, updatedAt: NOW, finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null,
    loop: { id: 'loop-a', round, step: 0 },
    ...patch,
  } as Task;
}
