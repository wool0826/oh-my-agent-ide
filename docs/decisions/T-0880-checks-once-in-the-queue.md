# T-0880: The full checks run once, in the merge queue

The user asked that the full checks run only in the merge queue, and that the queue does not run again what already passed.

1. **Before `request_merge` a Worker runs the type check, lint and the tests of what it changed.**
   - The queue runs the full tests, the build and the change's e2e files on what really merges, so the same run by the
     Worker before it said less and cost the same.
   - It still runs everything itself where nobody does after it: the queue has no tests of the repository to run, or the
     task does not say to merge. While the queue is build only (T-0659) the line says that no test runs at the merge.
2. **One module makes the words: `src/shared/workerChecks.ts`, as a "Checks" line in every code task message.**
   - It names the commands the queue runs in that repository now, so a check that is not in the list is known to be the
     Worker's. The standing instructions, tools, revert and compare texts only point at the line.
   - Rejected: the rule written out in each text, as before; they had drifted apart already.
   - The task that repairs a failed full run (T-0675) still runs everything itself: at its merge the queue runs the e2e files
     of the repair only, not those of the merges it repairs.
3. **A pass stands for a later run when the content is the same: the git tree, not the commit.**
   - Also the same: the tree of the base (it decides which e2e files run), the commands and which of them are left out, the
     installed packages, and Node.js. A pass without the e2e files or on the build alone never counts as a full one.
   - The packages are npm's record in `node_modules/.package-lock.json` and when each package's folder changed. With a
     linked package, another package manager, or scripts that install packages, it cannot be told, so the checks run.
   - The screen comparison is kept the same way, by itself, and only when it had no new screens to tell of.
   - The packages and Node.js are read again after a run; one during which they changed is not kept.
4. **Kept for three days, 200 at most, in `data/check-passes.jsonl`.**
   - The limit is for what the app cannot read, such as another compiler or the system's fonts. Using a pass does not renew it.
   - Only passes of the queue's own runs are kept. A failure, an error and a cut-off run are always run again.
   - A PR that left the queue is looked at anew when it comes back, so also in one session its pass counts only for the same
     content and packages. Where those cannot be told, its checks run again.
   - What an unfinished e2e run carries on (T-0699) hangs on all of the same facts now, not on the tree alone; else files that
     passed with other packages would have become part of a kept pass.
   - The full run after build-only merges (T-0675) neither takes nor leaves a pass.
5. **The user gets a new run through the Dispatcher: `set_merge_policy` with `recheck`.**
   - It forgets the repository's passes and what e2e runs carry on; a run going on at that time is not kept. Rejected: a button on the queue's row, as no new screen elements were wanted.
6. **A change of files that "cannot matter" is not skipped.**
   - No list of such files is safe for every repository: here `docs/decisions/` is read by a unit test, and what a test
     or a build reads cannot be known from outside. So any other content is checked.
