# T-0635: One place for task state groups and "is it merged"

Step 1 of the refactoring the user approved. The user chose to align the places that had drifted apart: `paused` in the
overlap forecast, and local merges where only the PR state was read.

1. **The groups of task statuses are named sets in `src/shared/taskStatus.ts`.**
   - Each group is built from smaller ones, so a new status is placed once. A test fails until it is placed.
   - A list with other members kept its own name (`CURRENT`, `KEEPS_AWAKE`) and was not merged by force.
   - A Worker's own status (`running`, `waiting`, `starting`) is not a task status, so its lists stay where they are.
2. **`isMerged` is the PR merged or a local merge commit; `prSettled` and `workSettled` are apart from it.**
   - `prSettled`: the PR merged or closed. `workSettled`: that, or merged locally.
   - Rejected: one function for all three. Watching a PR and reopening a task ask different things.
3. **A paused task counts in the overlap forecast** (the user's choice).
   - Its branch goes on once it is resumed, so new work can still meet it. `overlap.ts` counted it already.
4. **A local merge counts as merged in three places that read only the PR.**
   - `repo_status` no longer lists a branch merged in a local-only repository as unmerged. The queue squashes it, so git
     still counts its commits as ahead. A branch that a follow-up shares with its merged parent is left out only when
     both are merged, with a PR too, so the follow-up's new commits are not hidden.
   - A Worker's line for the Dispatcher says `merged` after such a task.
   - The refusal of a second revert says `merged` after a local revert that is merged.
5. **Automatic sleep still leaves `paused` out.**
   - Nothing runs for a paused task until the user resumes it, so it is no reason to keep the PC awake.
6. **Some comparisons stay as they were, because they ask something else.**
   - `afterDependency` and `after_task_id` wait for a task with a merge commit that was opened again.
   - The overlap rules and the CI waiver read only the PR: a task merged locally is done already, and a waiver counts
     only for a task with a PR.
   - `refState` reads `mergedAt`, which a local merge sets too.
   - Screens that draw a merged PR (the result icon, a bot's list, the export) look as before.
