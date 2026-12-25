# T-0601: Merge flow of local-only repositories

The user decided that a task waiting on `after_task_id` keeps waiting until the one before it is merged, in a
local-only repository too, also when the merge queue hands the work back or the user takes the branch out of the queue.
The rest was chosen here.

1. **A merge in a local-only repository ends the task like a merged PR.**
   - `mergeCommit` counts wherever a merged PR does: instructions after it open a follow-up on a new branch
     (follows T-0426), and `request_merge` on the merged task is refused with the reason.
   - Rejected: opening the merged task again. Its branch is behind the squash commit, so the same changes would come
     back as conflicts.

2. **Git says whether a finished local-only task left something to merge, and that is kept as `toMerge` on the task.**
   - No such branch, no commits past the default branch, or a merge that would change nothing: nothing to merge, so the
     waiting task starts (this part of 92 stays). Anything else waits, for which this changes 92.
   - When git cannot tell, the task waits and is looked at again every PR round. Starting early is the mistake that
     cannot be taken back.
   - Only a task others wait for is looked at, so nothing else runs more git.
   - Rejected: waiting for `mergeCommit` alone. A task that only read code, or whose branch was merged by hand and
     deleted, would hold the next one for ever.

3. **A failed fix of work that was handed back leaves the waiting tasks waiting.**
   - The earlier commits are still on the branch, as with a failed review fix on an open PR. A task chained while the
     work was being fixed counts too, so git is asked after any failure of a task that finished before.

4. **`start_task` with the task's id releases it from the merge.**
   - It exists already, and the check that the user asked for it (not the Dispatcher by itself) covers it. `all: true`
     still means held tasks only.
   - It is refused while the task before is in progress or in the merge queue: there the merge is on its way.
   - The released task drops `after_task_id` and starts from the default branch, without the unmerged work.
   - Rejected: a button. The task asked for no new screen.

5. **The Dispatcher hears once that tasks wait on work nothing is merging.**
   - At the finish without `request_merge`, when the user takes the branch out of the queue, and in the queue's own note
     when a merge fails. Not while the queue is working on it.

6. **A waiting task is never told to build on an unmerged local-only branch.**
   - It starts after the merge now, so its base is the default branch. Building on the branch made its own squash merge
     conflict with the squash of the one before it.

7. **A chain from an older version is put right at start.**
   - A task let go too early that has not started waits again; one that started keeps going.
   - A task waiting on work that was merged already, or left nothing to merge, starts.

8. **The result of a task in the merge queue says that the queue merges its branch.**
   - `git merge …` stays in the result of a task that did not call `request_merge`: there the merge is the user's.

9. **A report on a PR that is merged already leaves the task done.**
   - Nobody watches a merged PR, so "in review" would stay for good. A merge any task recorded for the PR counts.
   - A PR recorded as closed is watched again instead: it may have been opened again. Still closed, it settles in the next
     round without a second announcement.
   - A new PR no longer takes over the merged state of the task's earlier one, so it is watched.

10. **A cited PR is a chip only when its repository is registered or a task opened it.**
    - Changes 344 for PRs of other repositories: they stay plain links, and the app does not ask GitHub for them.

11. **The picked one of two attempts in a local-only repository is told to call `request_merge`.**
    - The note each attempt gets at the start stays as it is: the queue view removes it from saved prompts by its exact text.
