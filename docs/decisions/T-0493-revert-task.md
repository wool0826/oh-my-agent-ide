# T-0493: Reverting a merged task

1. **A revert is a tracked task of its own, linked to the original both ways.**
   - `revert_task(task_id, reason)` and the revert button on a done card or result row both call `revertTask`
     (main/agents/dispatcher.ts): a code task titled `Revert T-xxxx: <title>` on the same repository and topic, with
     `revertOf` on it and `revertedBy` on the original. Both show the other as a task chip.
   - Its Worker reverts on a branch, runs the checks and merges like any task: a PR squash-merged on GitHub (the merge
     policy line still applies), a fast-forward merge into the default branch in a local-only repository.
   - Rejected: reverting in the main process (no tests or build run, no conflict resolution); a new hand-written task
     each time (what #441 was).

2. **Only merged work can be reverted, once at a time.**
   - GitHub: the PR is MERGED. Local-only: the task is done on its branch (the user merges those by hand, so the app
     cannot tell; the Worker stops when nothing is on the default branch).
   - A revert under way or done refuses a second one; a failed revert, or one whose PR was closed, does not.

3. **The commit and its conflicts are found before the task is made.**
   - The PR's merge commit from `gh pr view --json mergeCommit`; a trial revert with `git merge-tree --merge-base`
     against `origin/<default>` names the conflicting files without touching a checkout. Both go into the prompt and the
     tool's answer. When either cannot be read, the Worker finds the commit itself.
   - Conflicts do not refuse the revert: the Worker resolves them so the task's change goes and later work stays, or
     runs `git revert --abort`, opens no PR, merges nothing and reports which files and why.

4. **The button asks in the page, with an optional reason.**
   - `s-undo` icon button (aria-label and title "Revert") beside the try and run-again buttons; the confirm dialog
     shows the task's title and a Reason field. The Dispatcher hears of it as an update.
   - Shown only where revert_task would accept it, so a refused press is rare (another revert made meanwhile).

5. **A local-only revert merges its own branch.**
   - Its task message replaces "the user merges the branch" with `git merge --ff-only <branch>` in the repository's own
     folder, only when that folder is on the default branch with nothing uncommitted; otherwise it says so.
