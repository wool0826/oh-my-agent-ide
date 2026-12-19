# T-0514: Today view cards, per-task change and local-only merges

Option A of the T-0508 mock-up, picked by the user. Follows T-0444.

1. **A local-only repository's merge is found by patch-id on its default branch.**
   - `git diff <default>...<branch> | git patch-id --stable` is compared with the patch-ids of the default branch's commits
     (`git log -p --no-merges --since=<a day before the oldest task>`); a fast-forward is the branch tip on the default branch,
     made after the task started. The task gets `mergedAt` (the commit's time) and `mergeCommit`.
   - Why: users squash-merge by hand, so `merge-base --is-ancestor` misses them, and a `merge-tree` comparison breaks once a
     later commit touches the same files. On hfs-zip-viewer this found all 14 merged branches.
   - Looked for every PR round and when the Today view opens, at most once a minute, for finished tasks of the last 30 days
     whose branch still exists. A deleted branch is not found (nothing to compare); `prState` stays null, so PR logic is untouched.
2. **A local merge changes the topic signature and the prompt says "merged".**
   - `topicSig` counts it like a merged PR, so the summary is written again; the prompt marks the task merged with its commit
     and drops the result sentences that name the branch ("The work is on branch …; merge it with …"). This also fixes the
     stale Trash and Reading progress summaries once their merges are found.
3. **The summary pass writes each task's change; the Dispatcher's `area` wins.**
   - Same Haiku pass, same JSON answer: per task `{ area, what }`, kept on `Task.change` with a signature of its title and
     result, so a new result writes it again. A topic whose task with a result has no change for it counts as stale (one
     pass per day after the update fills the old days in).
   - Stable names: the prompt gets each repository's area names of the last 30 days, most used first.
   - `create_task` takes an optional `area`, stored on `Task.area`, shown instead of the pass's. Rejected: a fixed area list
     per repository (would need upkeep by hand).
   - Main files: up to 3 changed files that are not tests, docs, i18n, pictures or lockfiles, as their last two path parts.
4. **Cards in CSS columns, the tasks in progress in a column of their own when the view is wide.**
   - `columns: 450px`: 2 columns at a 1280 window, 3 next to the Running column at 2560, 1 when narrow. Running moves to a
     360px column through a container query (view at least 1500px wide) only when something runs.
   - The summary is cut to two lines; until one is written the card shows only its rows (the old raw result text repeated them).
   - Tiles count merged, running, queued and no-code tasks for the day and each repository (only with more than one); a tile
     filters to its repository, pressed again it shows all. The day's count line at the foot is gone (the tiles hold it).
   - Grouping by area puts a repository's tasks of one area in one card; tasks with no area yet come last as "Other".
   - Today's queued and blocked tasks show in their topic (after its work) but are not part of its summary signature, so a
     queue change does not rewrite summaries.
