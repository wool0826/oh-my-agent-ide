# T-0427: UI overlap between running tasks and the merge queue's screen check

1. **A stylesheet's component group is the run of rules after a top-level `/* … */` comment.**
   - Chosen: a comment at column 0 outside any rule, `@media` block or other comment starts a group; its name is the
     comment's first words (cut at `: `, `. `, ` (`, ` — `, `; `, at most 48 characters). Lines before the first comment
     are `(top)`. Changed lines from `git diff -U0` against the merge-base fall in the group they are in, on both sides.
   - Why: `styles.css` already starts each component with such a comment (CLAUDE.md), so no new markers are needed.
   - Rejected: comparing whole files (every UI PR touches `styles.css`, so it would always overlap); parsing selectors
     (the same component spans many selectors and media blocks).

2. **A branch's UI parts are read again at the end of every Worker turn, from its changed files.**
   - Chosen: `Task.uiParts` holds `css:<file>#<group>` and `screen:<name>` (a visual baseline without its theme). Read
     with the changed files, follows T-0107's overlap, which only compared paths named in the prompt at creation.
   - Rejected: reading only at creation (the prompt rarely names groups or screens).

3. **An overlap is told once per new part, on both sides, and only warns.**
   - Chosen: the two tasks' Workers get an `[Overlap]` message while that task is the one they are running; the
     Dispatcher always gets an update naming which goes first and suggesting `after_task_id`; a chat event is logged
     and the Workers view shows a "UI overlap" row. Told parts are kept on both tasks (`uiOverlaps`) so a pair is told
     again only when a new part appears.
   - Earlier one: the task with a PR open, else the one made first.
   - Rejected: blocking on overlap (the task asked for warnings first); setting `after_task_id` on a running task (it
     only orders tasks before they start).

4. **When the earlier PR merges, the later task is told to rebase and regenerate its baselines.**
   - Chosen: its Worker is told while it runs; the Dispatcher is woken only when no Worker was told and the later task
     waits for its PR (otherwise no one would act on it).

5. **The merge queue compares screens locally, last, on the PR merged over its base, and blocks only on screens outside
   the PR's intent.**
   - Chosen: new phase `visual`, after checks and before merge, only for PRs touching UI files (`.css`, `.html`,
     `src/renderer/`, `src/shared/i18n/`, visual baselines) in repositories with an `e2e:visual` script. A worktree of
     the base with the PR merged in runs `npm run e2e:visual` (node_modules linked, 20 minutes at most). Screens whose
     baselines the PR changed are its intent; a diff on any other screen leaves the queue (`visual`).
   - Follows T-0424 (merge gate): the queue holds only on what this PR newly breaks.
   - A run that compared nothing (fails to start, times out, no merge) is run once more; if it still compared nothing,
     the PR is held and a card asks the user whether to merge it anyway (changed by T-0569 with the user's approval;
     before, it merged and the Dispatcher was told it merged on its checks alone).
   - When screens outside the intent differ, the base alone is run once more and screens that differ there too are
     left out (this machine's fonts, a baseline main left behind), so a PR stops only on what it newly changes.
   - The check runs the exact head the queue read (`headRefOid`); a head it cannot get is an error, never another
     commit. A PR listing 100 files or more (the `gh pr view` limit) is not read for its intent: an error.
   - Results are kept in memory by PR head; after a restart a head is checked again, and a PR that left on `visual`
     is compared again when put back.
   - The repository's `node_modules` is linked into the check's worktree; the link is taken out and checked gone
     before the worktree is removed, and leftovers of a run the app closed during are swept at the next run.
   - Rejected: running in CI (macOS/Linux runners would not match the Windows baselines); rebasing the PR branch itself
     (would push to the Worker's branch).
