# T-0659: Build-only merges, and what counts as other dependencies

1. **Two checkouts have the same dependencies when their lock files install the same, not when the texts are equal.**
   - `lockContent` in `src/shared/lockfile.ts` leaves out only the root project's own name and version. A text that is no
     JSON object is compared as it is.
   - Used by the merge queue's tests and e2e run, by "Try the branch" and by the app's own update. The update keeps a hash
     of it, so the first update after this one runs `npm ci` once more than it needs to.
   - Rejected: comparing only the versions of the packages, which would miss another integrity or an install script.
2. **When the dependencies do differ, the output of the failure goes to the Dispatcher, not to the Worker.**
   - The failure may come from the linked `node_modules` and not from the branch, so the Worker is not told to fix it.
     The Dispatcher gets the last 20 lines as an update and can pass them on.
   - Rejected: installing the branch's own packages for a second run, which is a larger change.
3. **Build only is an entry in the merge policy's own list, without an end.**
   - `set_merge_policy` takes `checks` (full, build) with `repo` (a name, or `*`). Full is the absence of an entry.
     A repository's own entry wins over the one for all; setting all takes the single ones off, so "back to full" leaves none.
   - Same guard as the CI waiver (follows T-0424). Removing a repository takes its entry off. An older version of the app drops the entry and runs every check.
   - Rejected: a setting in the window (the task wants no new element), and an end time (a batch takes days).
4. **A run's result counts only for the mode it ran in.**
   - A pass of build only never stands for a full run after the policy is set back, and the head is run again. The mode is
     read once per step of the queue, so one step never mixes two.
   - Setting build only ends a full run that is going on for that repository; the shorter one starts in its place. The other way
     round, a PR about to merge on its build alone does not when the policy was set back a moment before.
5. **Build only has its own phase and reasons: "Checking the build", "build failed", "build could not run".**
   - The old texts name tests, which would be wrong. No element is new.
   - The window gets the CI waivers only: its chip has a button to end a waiver, and build only is ended by the Dispatcher.
6. **What left the queue on a skipped check is named in the tool's answer and is not put back by itself.**
   - Its Worker may be working on the failure. It goes back from its row, or when the Worker calls `request_merge`.
   - A card that already asks about such an entry stays open until the entry goes back in line.
   - Rejected: putting all of them back at once, which would merge branches in the middle of a fix.
