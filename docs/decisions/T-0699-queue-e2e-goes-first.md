# T-0699: the merge queue's e2e run ends inside its limit

1. **The queue's run has e2e slots of its own, and the other runs start no new file while it has files left to start.**
   - `test/e2e/affected.mjs` starts the runner with `--first` when the queue runs it (`CI=1` and `OMA_E2E_BASE`, which
     only `src/main/mergeTests.ts` sets together). Such a run takes `first<n>.lock` instead of `<n>.lock`
     (`lockName` in `test/e2e/pool.mjs`), so it never waits, also not for a run of a branch from before this change.
   - While it has files left to start it keeps a marker (`first-<pid>`, touched every 5 s). A run that sees a live one
     starts no new file (`standsBack`); its files that run now end by themselves, and it says once that it waits. A
     marker not touched for 15 s, or whose process ended, counts no more, so a killed run holds nobody back.
   - Two runs that go first (two apps on one PC) share the queue's slots: each pauses a second after a file while the
     other has files left to start (`givesWay`).
   - Why not the limit: every merge waits for this run, and a Worker's own run has no limit, so the one that can wait
     waits. The limit stays at 15 minutes; see 4 for the numbers.
   - Until the Workers' branches hold this change their runs do not stand back, and the PC shows up to eight windows
     for that time. Measured so (below): each file takes about 40% longer, the whole still ends inside the limit.
   - Rejected: more files at a time for the queue's run on the shared slots (it would still wait its turn for each);
     a longer limit (the time went into waiting, which has no upper end with more Workers); a priority kept by the app
     (the queue's own files, which T-0675 changes now, and the slots are the runner's); stopping the Workers' files
     that run (their work is lost and their runs fail).

2. **The mapping itself selects nothing.**
   - `test/e2e/areas.mjs`, `readme-shots.mjs` and `shard.mjs` no longer select everything (`NO_FLOW`): no flow runs
     through them. A new e2e file's line in the mapping comes with that file, which runs itself, and
     `test/e2eAreas.test.ts` (in `npm test`, which the queue runs first) fails on a file without a line or a pattern
     that names no file.
   - The runner, the harness, the stand-ins and the reporter still select everything.
   - Rejected: narrowing the "everything" list further (the harness and the build do reach every flow).

3. **A run that was cut off is carried on: the files that passed are not run again.**
   - `affected.mjs` passes `--carry=<tree>`, the git tree of the checkout, for the queue's run only and when nothing
     in it is uncommitted (`queueFlags`); a Worker's checkout may change while its run goes on. The
     runner writes the files that passed to `<temp>/oma-e2e-carry/<tree>.json` after each one; the next run of the same
     tree leaves them out and says which. The record goes when the last of the files passed, and after 6 hours. A run
     that failed keeps it too: the same tree run again ("Try again" on a card) runs what did not pass.
   - The retry of T-0674 tests the same head with the same base taken in, so the same tree: it goes on with what did
     not finish. A moved base or a new commit is another tree and starts from nothing, as it must.
   - Only files that passed whole are kept; a failed or stopped file runs again.
   - Rejected: a record kept by the app's queue (its own files; the runner knows what passed), keying by the head
     commit (the queue tests a merge commit that is made anew for each try), and removing the record whenever a run
     reaches its end (a run whose files were stopped from outside reaches its end too, and lost the record in the
     first try of this).

4. **The limit stays at 15 minutes.**
   - See the measurements below: with other runs on the PC, a change like #595 ends in a fifth of it and everything in
     seven tenths, before any other run stands back. Nothing was found that the size of the selection would have to
     stretch it for.

5. **A flow reads the Dispatcher's news from `e2e:told`, not from what still waits.**
   - The full run on main failed in one flow ("build only: a PR merges without its tests…"), also at #593 and when
     run alone (2 of 6): it read the news that waits for the Dispatcher's next turn, and a turn the Dispatcher starts by
     itself 3 s after a Worker's news may have taken it. Not from #594 or #595.
   - `e2e:told` (a test hook, `src/main/ipc/e2e.ts`) gives all the news since the start, taken or waiting. The five
     reads in `mergeQueue.e2e.mjs` use it. 6 of 6 alone afterwards.
   - The flow of T-0674 ("a test run that does not end is tried once more…") waits for two runs stopped at a 5 s limit
     and a third one inside the usual 20 s: it timed out twice on a busy PC (once on main, once here). That one wait
     has 60 s now.

## Measurements

What was found for PRs #594 and #595 (2026-12-27, both stopped at "npm run e2e:affected did not finish in 15 minutes"):

- Both selected everything, 38 files and 408 flows, for one reason: each added a line to `test/e2e/areas.mjs`, which was
  on the "everything" list. Without it #594 selects 10 files (124 flows) and #595 14 files (162 flows). Of the last 60
  commits on main 20 selected everything, 14 of them through `areas.mjs` and 9 through nothing else.
- The queue's run did run four files at a time, but on the PC's four slots, shared in turns with the Workers' own full
  runs: such runs were under way both times (the Workers' logs say so). Measured the same way (the full run on main with one
  other run on the PC): 1,225 s, of which its files waited 2,994 s in all for a slot. The files themselves add up to
  1,759 s, 440 s at four at a time.
- Nothing hung: no file that never ends (the slowest takes 136 s), no leftover lock. Markers of killed runs lay in the
  slots folder, but they count for 3 s only.
- A run that was stopped at the limit started again from nothing.

On this PC (16 threads), 2026-12-27, while three or four other e2e runs held the PC's four slots and waited for
them:

| What ran | Before | After |
|---|---|---|
| The queue's run for #594 and #595 (everything) | stopped at 900 s, twice | |
| Everything, as the queue runs it (39 files, 421 flows) | 1,225 s (full run on main, one other run) | 636.5 s |
| A change like #595 without the mapping (14 files, 163 flows) | | 190.4 s |

- "After" is with the other runs not standing back (branches from before this change), so with eight windows at work.
- A run cut off after 50 s (6 files, 5 passed): the next run of the same tree ran the one file left.
- A Worker's run started while a queue marker stood: it waited 18 s, until the marker went, and then ran.
- The full run on main (`f19bb1d6`): 412 of 413 flows passed; the one that failed is in 5.
- The full run of this branch, as a Worker runs it, at the same hour: 421 of 421 passed in 1,275 s, of which its
  files waited 3,068 s in all for a slot. That is what the queue's run had to share before.
