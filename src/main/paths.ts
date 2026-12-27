import os from 'node:os';
import path from 'node:path';
import { loadSettings } from './settings';
import { ensureDir } from './util';
import { HOME_DIR, testHomeError } from '../shared/testHome';

let runningHome: string | null = null;

/** Layout under the IDE home. The home is read once per launch, so a new one in settings waits for a restart. */
export function paths() {
  const home = (runningHome ??= loadSettings().home);
  // Under the test runner the real home is off limits (T-0415): fail the test loudly rather than write into it.
  const err = testHomeError(path.resolve(home), path.join(os.homedir(), HOME_DIR), !!process.env.NODE_TEST_CONTEXT, process.platform !== 'linux');
  if (err) { runningHome = null; process.exitCode = 1; console.error(err); throw new Error(err); }
  return {
    home,
    repos: path.join(home, 'repos'),
    worktrees: path.join(home, 'worktrees'),
    workspaces: path.join(home, 'workspaces'),
    memory: path.join(home, 'memory'),
    plugin: path.join(home, 'plugin'),
    data: path.join(home, 'data'),
    state: path.join(home, 'data', 'state.json'),
    /** Chat that left state.json and tasks that ended, one record a line, only appended to (shared/stateSplit.ts). */
    chatFile: path.join(home, 'data', 'chat.jsonl'),
    tasksDone: path.join(home, 'data', 'tasks-done.jsonl'),
    /** Bookmarked messages, one a line, written whole on each change (main/bookmarks.ts, decision 322). */
    bookmarks: path.join(home, 'data', 'bookmarks.jsonl'),
    backups: path.join(home, 'data', 'backups'),
    /** Present while the move of the memory files into topics is not finished (memoryMove.ts); this PC's own, so not in memory/. */
    memoryMoving: path.join(home, 'data', 'memory-moving.json'),
    workerLogs: path.join(home, 'data', 'workers'),
    appLog: path.join(home, 'data', 'app.log'),
    /** Errors nothing caught and window pages that died, with their stacks (crash.ts). */
    crashLog: path.join(home, 'data', 'crash.log'),
    /** Present while the app runs; left behind by a run that did not quit (crash.ts). */
    runMarker: path.join(home, 'data', 'running.json'),
  };
}

/**
 * Where a Worker's tasks without a repository save their files, one folder a task (decision 321): under the IDE
 * home's workspaces, not in a repository Worker's worktree, so cleaning up the worktree does not take them along.
 * A Worker with no repository already works there.
 */
export const outputRoot = (workerId: string) => path.join(paths().workspaces, workerId);

export function ensureHome() {
  const p = paths();
  for (const d of [p.home, p.repos, p.worktrees, p.workspaces, p.memory, p.data, p.workerLogs]) ensureDir(d);
}
