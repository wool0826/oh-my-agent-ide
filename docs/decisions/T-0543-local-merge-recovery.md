# T-0543: the local merge queue keeps a branch put back and recovers from a restart mid-merge

1. **A local branch put back from its row is the user's, not its Worker's request (follows T-0522).**
   - What: `queueMerge` puts it back with `requestEntry(…, 'user')`, which leaves `requested` unset, as `enqueue` does
     for a PR the user adds. It is not taken out for the failed turn that it was put back after.
   - Why: a failed task's branch, put back from its row, was pruned at the next queue step (T-0535 audit, row put back).
   - Rejected: dropping the prune rule for failed turns. A failed turn after `request_merge` still means the work may
     not be what was asked to merge, so a Worker's own request still leaves the queue.
2. **Before the default branch moves, the entry notes the commit it moves to, and the state is written at once.**
   - What: `moving: { commit, at }` on the entry (`movingEntry`), then `flushNow()`, then `moveDefault`. The note is
     cleared when the move returns.
   - Why: the state is saved 300 ms after a change. An app that stopped just after the move kept no `merging` phase,
     so the old tip check never ran.
3. **An entry an earlier app was moving is looked into before anything else (shared/queueRecovery.ts).**
   - Squash commit found among the default branch's latest 50 first-parent commits (`Task: T-xxxx`, made after the
     task): recorded as the task's merge, as the tip check did. It now looks beyond the tip, since another commit may
     have landed on top.
   - Not found: `undoMove` deletes two locks: the branch's ref lock and the checkout's `index.lock`. It deletes them
     only if they were made between the move and this app's start. It then puts back a fast-forward cut halfway: the
     checkout's files and index go back to HEAD. The entry goes back to waiting, then is tested and merged again.
   - The look waits 2 minutes from the move (`MOVE_MAX_MS`), because a git the old app left may still be finishing.
   - A change in the checkout that the cut merge does not explain is the user's work, so nothing is put back. A
     tracked file the merge does not touch, or one it touches with other content, counts. The entry then leaves as
     `mergeFailed` with that reason at once, rather than after a new test run. Untracked files the merge does not add
     are left, and so is an untracked file it adds that was not written since the move began.
   - The move does not start when the note could not be written (`flushNow` failed); the next step tries again.
   - Rejected: always resetting the checkout (it could drop the user's work); keeping the tested commit across the
     restart to skip the new test run (results are kept by head in memory, decision T-0522 #3).
