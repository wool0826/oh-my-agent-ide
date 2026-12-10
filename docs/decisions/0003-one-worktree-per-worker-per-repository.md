3. **One worktree per Worker per repository** (`<home>/worktrees/<repo>/<W-id>`).
   - For each task the Worker creates a new `agent/t-xxxx` branch inside that worktree.
   - Why: when the same Worker continues, the session's folder must not change (resume is tied to the folder path).
