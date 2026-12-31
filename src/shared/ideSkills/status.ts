import type { IdeSkill } from './skill';

/** /status: where the work stands now. The phone's /status is the app's own answer (shared/remoteChat.ts). */
export const status: IdeSkill = {
  backsUp: false,
  steps: () => [
    'Tell the user where the work stands. Read it now with list_tasks and list_workers, not from memory of this conversation.',
    '1. Lead with what waits for the user: open decisions, blocked and failed tasks, each with what it needs.',
    '2. Then what is running (Worker, task, its step), what is queued and behind what, and what waits in the merge queue.',
    '3. One short line each, with the task id. Leave out finished work unless the user asks for it. When nothing is open, say so in one line.',
    '4. Only report: start, stop, change or post nothing.',
  ],
};
