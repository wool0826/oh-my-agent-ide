4. **When a PR is merged or closed** the local and remote branches are deleted and the worktree goes back to the default branch.
   - The worktree folder itself is removed when the Worker is archived.
   - This is the only difference from the agreed plan ("delete the worktree on merge"): a Worker that keeps its context needs its folder to take the next task.
