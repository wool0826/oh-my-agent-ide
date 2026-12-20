# T-0542: low items 10–12 of the T-0535 audit

1. **A held or scheduled task does not hold a ready update's restart.** (follows T-0538)
   - What: `applyBlockers` counts queued tasks only when they are not `held`.
   - Why: a scheduled task may wait for days, and its start time is kept across the restart (`armSchedule` at start).
   - Rejected: counting a scheduled task due within some minutes; the restart takes seconds and the time is kept.
2. **A turn's spend goes to the Worker's open task, otherwise its latest started one.**
   - What: `spendTask` (shared/currentTask.ts) skips a task chained after the last one that still waits blocked.
   - Why: a message to the idle Worker about its last task was charged to the follow-up that had not started.
   - Rejected: changing `currentTask`, which every screen and the steps tools use.
3. **The merge queue's test checkout gets no linked `node_modules` when a script installs packages.**
   - What: `installsPackages` looks for an install command (`npm ci`, `npm install`, `pnpm i`, a bare `yarn`, …) in
     the scripts the checks run, their pre/post scripts and the scripts they `npm run`; the checks then run without
     the link. A script the checks never run (`setup`) does not count, or every PR of that repository would fail.
   - Why: checked by hand, `npm ci` in a folder whose `node_modules` is a junction empties the target folder, that is
     the main checkout's own packages.
   - Rejected: a copy of `node_modules` (slow, large).
   - Not changed: the visual check (T-0535 item 2's area); its script is this repository's, which installs nothing.
4. **The main build drops a stale `.git/index.lock` in its own clone before it starts.**
   - What: `buildMain` removes the lock before fetch and reset.
   - Why: `stopBuild` kills git when the app quits; a git killed mid-reset leaves the lock, and every later reset
     fails. Only one build uses that clone at a time.
5. **The sleep command stopped well past its timeout counts as waking, not a failure.**
   - What: `sleepOutcome`: killed after more than twice `SLEEP_COMMAND_MS` is logged as info.
   - Why: the timeout's clock runs on after the computer wakes, so a sleep that worked was logged as a failure.
6. **read_files reads UTF-16 by its byte-order mark and drops a UTF-8 one; a limit past the cap says where to read on.**
   - What: `textOf` decodes the bytes; `limitCut` marks a cut limit so the range ends with the read-on line.
7. **Left as they are:**
   - The steps refusal in follow-up turns: `currentTask` falls back to the last task since #201, and tasks are never
     removed, so "No task in progress" only comes for a Worker with no task. Not reproduced.
   - A failed task's local branch put back into the queue and pruned: the rule (`prune`, requested entries) is T-0535
     item 7's area.
   - A restart during a local merge: the known limitation of T-0522, larger than this task.
