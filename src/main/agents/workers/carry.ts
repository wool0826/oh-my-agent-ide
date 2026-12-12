// The record of a Worker's open task (shared/taskCarry.ts), one file per Worker next to its log:
// data/workers/W-xx.task.json. Written when the plan changes and before any compaction, given back after a
// compaction (Claude: the SessionStart hook with source "compact") and after a restart (with the resume message),
// and read at start to bring back steps the saved state missed.

import fs from 'node:fs';
import path from 'node:path';
import type { HookCallbackMatcher } from '@anthropic-ai/claude-agent-sdk';
import { t } from '../../i18n';
import { log } from '../../log';
import { paths } from '../../paths';
import { store } from '../../store';
import { nowIso, writeJsonAtomic } from '../../util';
import type { WorkerManager } from '../workers';
import { RESUME_MSG } from '../workerText';
import { stepView } from '../../../shared/steps';
import { carryOf, carryText, parseCarry, restoreSteps, type TaskCarry } from '../../../shared/taskCarry';
import type { Worker } from '../../../shared/types';

export const carryFile = (workerId: string) => path.join(paths().workerLogs, `${workerId}.task.json`);

export function readCarry(workerId: string): TaskCarry | null {
  try {
    return parseCarry(JSON.parse(fs.readFileSync(carryFile(workerId), 'utf8')));
  } catch {
    return null;
  }
}

/** Write the record of the Worker's open task now (no debounce: a crash right after keeps it). Null with no open task. */
export function saveCarry(m: WorkerManager, w: Worker): TaskCarry | null {
  const task = m.currentTask(w);
  if (!task) return null;
  const c = carryOf(w, task, nowIso());
  try {
    writeJsonAtomic(carryFile(w.id), c);
  } catch (e) {
    log.warn(`[${w.id}] task record not written`, (e as Error).message);
  }
  return c;
}

/**
 * The record to give the Worker back, with the task's steps brought back from the file first when the task lost
 * them. Null with no open task. Logged in the Worker's conversation.
 */
export function carryBack(m: WorkerManager, w: Worker, why: 'compact' | 'restart'): string | null {
  const task = m.currentTask(w);
  if (!task) return null;
  if (restoreSteps(task, readCarry(w.id))) store.changed();
  const c = saveCarry(m, w) ?? carryOf(w, task, nowIso());
  const v = stepView(task);
  store.log(w.id, 'event', t('log.carried', { task: task.id, done: v?.done ?? 0, total: v?.total ?? 0 }), task.id);
  return carryText(c, why);
}

/**
 * The message that resumes a task the restart interrupted, with the task's record: its plan may be newer than the
 * conversation. Built when it is sent (a resume held for a slot is sent later), so the record is current.
 */
export function resumeText(m: WorkerManager, w: Worker): string {
  const record = carryBack(m, w, 'restart');
  return record ? `${RESUME_MSG}\n\n${record}` : RESUME_MSG;
}

/**
 * At start: an open task whose saved state has fewer steps done than its Worker's record (the app stopped between a
 * step_done and the next save) gets them back. Returns how many tasks changed.
 */
export function restoreCarries(workers: Worker[], find: (id: string) => Parameters<typeof restoreSteps>[0] | null): number {
  let n = 0;
  for (const w of workers) {
    const c = readCarry(w.id);
    if (!c || c.workerId !== w.id || !w.taskIds.includes(c.taskId)) continue;
    const task = find(c.taskId);
    if (task && restoreSteps(task, c)) {
      n += 1;
      log.info(`[${w.id}] ${c.taskId}: steps brought back from the task record`);
    }
  }
  return n;
}

/**
 * Claude Code's compaction hooks for a Worker's session. Before any compaction (the app's /compact or Claude Code's
 * own mid-turn one) the record is written; after it, the record goes back into the conversation. Not for the
 * compaction before a new task: the finished task is what the summary drops on purpose, and the new task's message
 * follows it.
 */
export function carryHooks(m: WorkerManager, w: Worker): { PreCompact: HookCallbackMatcher[]; SessionStart: HookCallbackMatcher[] } {
  const beforeTask = () => !!m.sessions.get(w.id)?.compactingForTask;
  return {
    PreCompact: [{
      hooks: [async (input) => {
        if (input.hook_event_name === 'PreCompact' && !beforeTask()) saveCarry(m, w);
        return {};
      }],
    }],
    SessionStart: [{
      hooks: [async (input) => {
        if (input.hook_event_name !== 'SessionStart' || input.source !== 'compact' || beforeTask()) return {};
        const text = carryBack(m, w, 'compact');
        return text ? { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } } : {};
      }],
    }],
  };
}
