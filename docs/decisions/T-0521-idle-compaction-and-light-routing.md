# T-0521: idle Workers compacted in the background, lighter Workers for unrelated work

1. **An idle Claude Worker with 100K or more of context is compacted in the background once it has been idle for 30 minutes, until 55 minutes** (`idleCompactSkip` in `src/shared/idleCompact.ts`, run by the 30-second sweep; follows 198 and T-0392 2).
   - Measured from the Worker logs of 12-18 and 12-19: 69 compactions before a new task, median 188K → 11K, median 35 s before the task message went out. 23 next tasks came after 55 minutes or more of idle time, when the 1-hour cache (T-0392 3) had expired, so they compacted 2,970K of context without the cache.
   - Why 30 minutes: follow-ups and the next task often come sooner (25 of 54 next tasks within 15 minutes). Until then a Worker keeps its whole last task, as 198 wants, and a task that comes then still compacts first, on a warm cache.
   - Why stop at 55 minutes: after that the cache is likely cold. A compaction then costs no less than the one before the next task, and that task may never come.
   - Replayed on the same two days: 20 next tasks would have started without a compaction wait, and 17 compactions would have read 2,970K from the warm cache instead of without it. 9 Workers with 100K or more got no task afterwards, and 3 of them were archived; each would have cost one warm-cache compaction.
   - Skipped: Codex Workers, which the app does not compact; any Worker that could not take new work (busy, compacting, archived, in error, a task open or queued for it); a Worker with no open session, because a reopened one would miss the cache; and an account held by a limit or past the usage warning threshold.
   - A compaction that fails is not asked again for the same task until the context grows 20K more. A usage limit during it gives it up instead of moving the session to another account, unless a message is waiting for it.
   - The compaction's turn counts as activity: the Worker's idle time, its "recent" routing score and the auto-archive clock start again from its end.
   - A message sent during the compaction waits for it, as with the compaction before a task, and the task record is not written (no task is open). The compaction's usage counts toward the Worker's latest task, as any turn outside a task does.
   - The compaction instructions, the 100K and 20K-growth rules and the 250K mid-task compaction are unchanged.
   - Rejected:
     - Compacting when the task ends, which 198 reversed: follow-ups would lose the task.
     - A new session instead of a compaction for unrelated work (T-0515 #7): it drops the repository lessons and the open PR state that the compaction keeps.

2. **A candidate that shares no words with a new task and would be compacted before it ranks after every other candidate** (`Candidate.heavy` in `rankWorkers`, changes the cost-only ordering of T-0154 for unrelated work).
   - Why: unrelated context earns nothing, and a Worker under 100K starts at once without a compaction. Before, four past tasks in the repository and recent activity could outweigh 200K of context.
   - Related work is unchanged: a Worker that shares words with the task still wins at any size.
   - With only heavy candidates, one is still reused (compacted first). No new Worker is made because of size alone.
   - The Dispatcher's prompt now says to leave out `worker_id` for work unrelated to a Worker's past tasks, so this pick applies.
