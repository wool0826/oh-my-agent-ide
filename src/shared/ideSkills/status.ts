import type { Decision, MergeQueueEntry } from '../types';
import type { IdeSkill } from './skill';

/** /status: where the work stands now. The phone's /status is the app's own answer (shared/remoteChat.ts). */
export const status: IdeSkill = {
  backsUp: false,
  steps: ({ board }) => [
    'Tell the user where the work stands. Read it now with list_tasks and list_workers, not from memory of this conversation. What those do not show, as it was when the command was sent:',
    ...board,
    '1. Lead with what waits for the user: the open decisions above, then blocked and failed tasks, each with what it needs.',
    '2. Then what is running (Worker, task, its step), what is queued and behind what, and the merge queue.',
    '3. One short line each, with the task id. Leave out finished work unless the user asks for it. When nothing is open, say so in one line.',
    '4. Only report: start, stop, change or post nothing.',
  ],
};

/** The open decisions, a Worker's too, and the merge queue in its order. `name`: a decision as the inbox names it. */
export function boardLines(
  decisions: readonly Pick<Decision, 'status' | 'source' | 'workerId' | 'taskId' | 'title' | 'code'>[],
  queue: readonly Pick<MergeQueueEntry, 'taskId' | 'phase'>[],
  name: (d: Pick<Decision, 'source' | 'title' | 'code'>) => string,
): string[] {
  const open = decisions.filter((d) => d.status === 'pending');
  return [
    `- Open decisions: ${open.length || 'none'}`,
    ...open.map((d) => `  - ${[d.workerId ?? 'Dispatcher', d.taskId, d.source].filter(Boolean).join(', ')}: ${name(d).replace(/\s+/g, ' ').slice(0, 160)}`),
    `- Merge queue: ${queue.length ? queue.map((q, i) => `${i + 1}. ${q.taskId} (${q.phase})`).join(', ') : 'empty'}`,
  ];
}
