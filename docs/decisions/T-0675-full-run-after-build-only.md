# T-0675: the full tests run once by themselves after build-only merges

1. **The run starts when the repository has been quiet for 60 seconds.**
   - Quiet: something was merged on its build alone, and no code task of the repository is running, waiting, paused, queued, blocked or in the merge queue.
   - The wait lets the Dispatcher hand out follow-up tasks first; without it a chain of tasks would be tested after each link.
   - Not holding it back: held and scheduled tasks, tasks that wait for one of those, and an open PR nobody asked to merge. Each can stay for days.
   - `OMA_FULL_RUN_QUIET_MS` shortens the wait, for tests only. It is not a setting.
2. **"Full" is what the merge queue runs in its full mode, on the default branch.**
   - Typecheck, lint, tests, build, the e2e files of what changed since the last full run, and the screen comparison when the change needs it. Rejected: every e2e file, as the queue never asks that of a merge either.
   - It runs in the check worktree of the queue and takes its turn with other merges for it; the user's checkout is not touched.
   - The rules are in `src/shared/fullRun.ts`; `src/main/fullRun.ts` carries them out.
3. **Both results put the checks back to full, for that repository only.**
   - A repository under `*` gets an entry of its own that says full; the `*` entry stays for the others.
   - The user setting the checks to full by hand drops the waiting run, as they decided.
4. **A merge made during the run gets a run of its own.**
   - The result names the commit that was tested, so a merge after it is not covered. It waits for the next quiet time, although the checks are full by then.
   - A commit that had its run is never run again.
5. **A failure makes one repair task; the same failure does not make a second one.**
   - Same: the same command fails with no new failing test, and the repair task of the first was not merged before this run began.
   - A command that names no tests (typecheck, lint, build) is compared by the error lines of its output.
   - A cancelled repair task counts too: the user did not want it, and the Dispatcher is told that nobody may be on it.
   - Dependencies that differ from the lockfile also make a repair task: the default branch is broken either way.
6. **A run that did not finish follows the rule of the merge queue (follows T-0674).**
   - One more try, then a card: try again, or create a repair task. Only the user answers it. The count uses `src/shared/mergeRetry.ts`.
   - An answer with the user's own words starts nothing (follows T-0682). The Dispatcher is told how: setting build only once more runs it again, full ends the wait. Rejected: posting the card again, as the words may already say what to do.
   - Closing the app during the run counts as a try, so a run that brings the PC down cannot repeat forever.
   - A run that could not start at all asks at once, as a second try would say the same.
   - A default branch that cannot be read (offline) is looked at again after 5 minutes and is not counted.
7. **The computer stays awake, and updates wait, while the run is on.**
   - The same as for the checks of a merge.
8. **PRs merged by GitHub's own merge queue are not recorded.**
   - GitHub ran its checks on what it merged, so they were not build-only.
