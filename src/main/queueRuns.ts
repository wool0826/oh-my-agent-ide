// What the merge queue runs for a repository as it is now (shared/workerChecks.ts, T-0880): the scripts of its main
// checkout and the merge policy.

import { buildOnly } from './ciGate';
import { scriptsIn } from './mergeTests';
import { store } from './store';
import { isLocalRepo } from '../shared/localRepo';
import { queueRuns, type QueueRuns } from '../shared/workerChecks';
import type { Repo } from '../shared/types';

export const queueRunsOf = (repo: Repo | null | undefined): QueueRuns =>
  queueRuns(repo ? scriptsIn(repo.path) : null, { buildOnly: buildOnly(repo?.name), local: isLocalRepo(repo) });

/** Who runs the tests of a repository's merges. */
export const checkedBy = (repo: string | null | undefined) => queueRunsOf(repo ? store.repo(repo) : null).by;
