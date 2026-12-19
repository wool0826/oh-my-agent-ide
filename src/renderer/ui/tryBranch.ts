// Trying a task's branch of this app as a preview window (T-0497, shared/tryBranch.ts, main/tryBranch.ts): one icon
// button on a task's card and result row. It starts the build, stops it, or closes the open preview.
import { tryRef } from '../../shared/tryBranch';
import type { Task } from '../../shared/types';
import { esc, iconButton, S, spinner, sym, t, toast, tryCall } from './core';

/** The card's try button for a task of this app with a branch (or a merged PR), as its preview stands; '' for others. */
export function tryActs(x: Task | null): string {
  if (!x || !S || !tryRef(x, S.repos)) return '';
  const v = S.tries?.find((y) => y.taskId === x.id);
  const attrs = ` data-id="${esc(x.id)}"`;
  if (!v) return iconButton('task-try', 's-play', t('try.start'), { attrs });
  if (v.phase === 'running') return iconButton('task-try-stop', 's-stop', t('try.close'), { attrs });
  // While it builds, the spinner is the button: pressing it stops the build.
  const label = t('try.building');
  return iconButton('task-try-stop', 's-spin', label, { attrs }).replace(sym('s-spin'), spinner());
}

export async function startTry(id: string) {
  toast(t('try.started', { id }), false, undefined, 'run');
  const r = await tryCall('task:try', id);
  if (!r.ok) toast(t('try.failed', { msg: r.error }), true);
}

export function stopTry(id: string) {
  void tryCall('task:tryStop', id);
}
