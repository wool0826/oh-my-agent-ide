# T-0570: e2e files of the changed area in the merge queue

1. **The queue runs `npm run e2e:affected` last, on what would merge, in a repository that has that script.**
   - After the base is taken in and the tests and the build passed (`checkCommands` in `src/shared/mergeQueue.ts`), so
     a broken build never starts a window. A repository without the script is checked as before.
   - The script (`test/e2e/affected.mjs`) lists what changed since the base (`OMA_E2E_BASE`: `origin/<base>` for a PR,
     the base commit for a local branch), builds, and runs the files through the parallel runner of the first PR
     (follows `T-0570-parallel-e2e.md`), so it shares the PC's four e2e slots with the Workers' own runs.
   - Rejected: the full `npm run e2e` in the queue (6 minutes for every PR, one PR at a time) and a list of files
     kept by the app (the mapping belongs to the repository whose flows it names).

2. **A changed path maps to e2e files by one pattern per file, in `test/e2e/areas.mjs`.**
   - App code (`src/`) runs the files whose pattern names it, plus three smoke files (`crash`, `storage`, `realuse`:
     the app starts, takes a task to its result, keeps its state). A changed e2e file runs itself. A stylesheet or
     page also runs `access`, `layout` and `popups`.
   - Maps to nothing (docs, unit tests, scripts, skills): no window starts, the step passes in about a second.
   - Maps to everything: the runner and every helper beside the flows (harness, stand-ins, reporter), the build,
     `package.json`, the lockfile, the preload, `paths.ts` and the IPC `handle`/`index`. The main wiring (`src/main/index.ts`), the e2e hooks and the fake agent's script
     are left out of this on purpose: 30% of the last three weeks' PRs touch one of them for a flow of their own,
     which runs anyway, and the smoke files go through all three.
   - A new e2e file needs its line: `test/e2eAreas.test.ts` fails until it has one.
   - Rejected: following imports from each e2e file (every flow starts the whole app, so each one reaches nearly
     everything) and a hand-kept list of source files per flow (stale at the next new file).

3. **The step has 15 minutes; the wait it adds is about 2 minutes for a typical PR.**
   - Measured on this PC as the queue runs it (a detached checkout in the temp folder, `node_modules` linked): the
     smoke files alone 33 s, a change to the queue's own code (6 files, 37 flows) 42 s, everything (34 files, 338
     flows) 365 s.
   - Estimated from the per-file times of a full run (which are longer than a small set's, four files being at work
     all the time) (16 threads, four at a time), over the 219 commits main took in
     the last three weeks: nothing to run for 2%, smoke files only about 1 minute, median 1 min 48 s, three in four
     under 2 min 20 s, nine in ten under 4 min 5 s, everything (8%) about 6 min 10 s; 2 min 12 s on average.
   - 15 minutes is twice the full run with the slots shared with one other run. Past it the run is stopped and
     counts as one that could not run (4).

4. **A failing flow goes back to the PR's Worker like a failing test; a run that could not start holds the PR and asks the user.**
   - Exit 1 (a flow failed): `fail`, left as `tests`, and the Worker gets the command and the end of its output,
     which names the flow and its file.
   - Any other end (no list from git, the build failed, the runner did not start, the time limit): left as
     `e2eError` with the reason, and one card that only the user answers (follows T-0569): "Merge anyway" merges it
     after its tests and build without the e2e files and says so in the merged note; "Keep held" leaves it.
     The Worker is not sent a failure it cannot fix.
   - "Merge anyway" stays with the PR's place in the queue, not with one commit, as T-0569's does for the screens:
     a push after it merges without the e2e files too. Tying both to the head is one change for both, not made here.
   - A file that printed no result (it could not start) counts as a failed flow and goes to the Worker: a broken e2e
     file of the PR's own is the common cause, and the Worker can say when it is the PC's.
   - A branch of a repository with no remote has no hold card (T-0569 gave it none either): it is left with the error.
   - Rejected: handing "could not run" to the Worker (it would chase a fault of the PC) and merging without it
     silently (the gap this task closes).
