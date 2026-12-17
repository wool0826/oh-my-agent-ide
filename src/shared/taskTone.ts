// The pill tone of a state (T-0398, UI audit C3): one colour a state on every screen, the spec's hand-out table
// (docs/design-system/02-design-system.md, pills): running accent, waiting on the user ask, failed danger, queued and
// stalled warning, an open PR pr-open, done success, stopped, idle and archived neutral.

import type { Task } from './types';
import type { WorkerState } from './workerState';

export type Tone = '' | 'accent' | 'ask' | 'danger' | 'warning' | 'pr-open' | 'success';

/** The tone of a task's own status (a summary, a comparison card). A stopped task is neutral, not a failure. */
export function taskTone(x: Pick<Task, 'status' | 'stopped'>): Tone {
  switch (x.status) {
    case 'running': return 'accent';
    case 'waiting': return 'ask';
    case 'failed': return x.stopped ? '' : 'danger';
    case 'queued': case 'blocked': return 'warning';
    case 'pr_open': return 'pr-open';
    case 'done': return 'success';
    default: return '';
  }
}

/** The tone of a Worker's state (its list row, its inspector header): the same colours as a task's. */
export function workerTone(s: WorkerState): Tone {
  switch (s) {
    case 'run': return 'accent';
    case 'ask': return 'ask';
    case 'failed': return 'danger';
    case 'stalled': case 'asked': case 'queued': return 'warning';
    case 'pr': return 'pr-open';
    case 'done': return 'success';
    default: return '';
  }
}
