// Who checks a Worker's work (T-0880): before its merge a Worker runs only the quick checks and the tests of what it
// changed, and the merge queue runs all of them once, on what merges. Every text that tells a Worker what to run is made
// from here: its task message says it in full (the Checks line), the other texts point at that line, and what the queue
// sends back names the checks again (ownChecks in shared/prMerge.ts).

import { E2E_COMMAND, checkCommands } from './mergeQueue';
import type { CheckedBy } from './prMerge';
import { VISUAL_SCRIPT } from './visualGate';

/** What the merge queue runs for a repository now, and what that leaves to the Worker. */
export interface QueueRuns {
  by: CheckedBy;
  /** Its commands, in their order; the screen comparison last, which it makes only for a PR that touches the UI. */
  cmds: readonly string[];
}

export function queueRuns(scripts: Record<string, unknown> | null | undefined, a: { buildOnly: boolean; local: boolean }): QueueRuns {
  const cmds = checkCommands(scripts, a.buildOnly ? 'build' : 'full');
  const visual = scripts?.[VISUAL_SCRIPT];
  const screens = !a.buildOnly && !a.local && typeof visual === 'string' && !!visual.trim();
  // No tests even with every check on: nothing after the Worker would run them.
  const by = !checkCommands(scripts).includes('npm test') ? 'worker' : a.buildOnly ? 'build' : 'queue';
  return { by, cmds: [...cmds, ...(screens ? [`npm run ${VISUAL_SCRIPT}`] : [])] };
}

/** How the other texts name what the Worker runs: its task message says what that is. */
export const CHECKS_PASS = 'the checks your task message\'s "Checks" line gives you pass';

const HEAD = 'Checks (app state; this line wins over general rules on tests and builds in this message, your instructions, CLAUDE.md or AGENTS.md; only a task that says why it needs a full run of your own still gets one):';
const FULL = 'the repository\'s full tests and build';

/** The task message's line on what the Worker runs, and what the merge queue runs after it. */
export function checksLine(q: QueueRuns): string {
  const list = q.cmds.map((c) => `\`${c}\``).join(', ');
  if (q.by === 'worker') {
    return `${HEAD} the merge queue has no tests of this repository to run (${list ? `it runs only ${list}` : 'it runs nothing'}), so nobody checks your work after you. Once it is finished, run every check the repository has (tests, lint, build) and make them pass, before you call request_merge or end the task.`;
  }
  const own = 'when this message says to merge, run only typecheck, lint and the tests related to your change before request_merge, and make them pass.';
  const after = q.by === 'build'
    ? `Merge checks are build only for now: on what merges the queue runs only ${list}. npm test, the e2e files and the screen comparison are NOT run at the merge, so it does not catch what they would: take the related tests (e2e files too, where the repository has them) seriously. The app runs every check once on the default branch after the last such merge.`
    : `Do not run the full tests${q.cmds.includes('npm run build') ? ', the build' : ''}${q.cmds.includes(E2E_COMMAND) ? ', the full e2e' : ''} yourself: the merge queue runs ${list} once, on your work with the latest default branch taken in${q.cmds.includes(E2E_COMMAND) ? ` (\`${E2E_COMMAND}\` picks the e2e files your change calls for)` : ''}, and a failure comes back to you.`;
  return `${HEAD} ${own} ${after} The queue runs nothing beyond that list: a check of the repository that is not in it (a build, an e2e run) is yours to run when your change can affect it. When this message does not say to merge, no queue run follows your work: run ${FULL} once yourself before you end the task.`;
}
