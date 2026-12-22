# T-0557: a task's branch is the one its Worker really uses

1. **agent/<id> is only the starting name; the task records the branch its Worker really uses.**
   - The worktree's branch is read after a shell command, at the report and on request_merge; the PR monitor reads the PR's head. Each sets `task.branch` when the shared rule (`adoptedBranch`, `src/shared/taskBranch.ts`) allows it. It is persisted, so it stays the same after a restart.
   - Why: a Worker following the user's rules named its branch feature/…, and the queue looked for agent/t-1091.
   - Rejected: dropping the recorded branch and asking gh for "the Worker's PR" by author. Every Worker uses the same gh account, so the author does not tell the tasks apart.

2. **A branch a task may not take keeps the record unchanged, and request_merge says why.**
   - Refused: an invalid name; the default branch; long-lived names (master, main, trunk, develop, dev, staging, stable, production, prod, gh-pages, release, release/*, hotfix); another open task's branch in the same repository. A parent, a follow-up, a cancelled task and a merged or closed one do not hold a name.
   - request_merge's refusals name what was expected and what was found. This covers a fork's head, a PR in another repository, another head branch, and a closed PR.

3. **Away mode follows only the recorded branch (follows T-0539).**
   - `awayOwnBranch` approves pushes to `task.branch` alone, and never a protected or invalid name. It adopts nothing itself. The name is the one recorded from the worktree under rule 2, so a push to any other name (another task's, the user's, a `src:dst` to elsewhere) still asks.
   - Force push, a push to the default branch and merges in other repositories stay refused.

4. **Clean-up deletes only branches the app recorded for a task.**
   - The candidates are agent/* plus the branches recorded on code tasks of that repository, never a protected name. They feed merge_local_branches, repo_status, the local default pick, and the branch deleted after a merge.
   - A user's own feature/… branch is never listed or deleted.
   - The PR monitor's clean-up no longer falls back to the PR's head name.
