// Taking a repository off the list, from its view or a card the user approved (T-0881).
import { afterMerge } from './afterMerge';
import { workers } from './agents/workers';
import { fullRuns } from './fullRun';
import { removeRepo } from './repos';
import { runs } from './runs';
import { store } from './store';

/**
 * Refused while one of its tasks is open; its Workers are archived and their worktrees removed first. Gives back the
 * Workers whose worktree stayed for its uncommitted changes. The clone itself is not deleted.
 */
export async function takeOffRepo(name: string): Promise<string[]> {
  workers.checkRetire(name); // refused before anything is stopped
  for (const w of store.data.workers) if (w.repo === name) runs.stop(w.id);
  const kept = await workers.retireRepo(name);
  removeRepo(name);
  afterMerge.forget(name);
  fullRuns.forget(name);
  return kept;
}
