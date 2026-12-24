# T-0570: `npm run e2e` runs files side by side

The user approved the change itself (candidate 3 of the T-0568 report): run e2e in parallel on the Worker side. The
choices below are the ones the user did not make.

1. **A pool of files, not fixed shards.**
   - Chosen: `test/e2e/run.mjs` starts the files longest first and the next one as soon as one ends, each file its own
     `node --test`. Nothing to balance by hand, and a slow file does not hold a whole shard back.
   - Each flow already had its own app, profile and port, so no flow had to change. `test/e2e/shard.mjs` stays for
     runners that each take one shard.
   - Rejected: N copies of `shard.mjs i/N` (shards dealt by flow count differ in time: 80 s files with 13 and with 34
     flows).

2. **Four files at a time on a 16-thread PC: a quarter of the machine's threads, four at most.**
   - Measured on this PC (2026-12-24, 333 flows in 33 files, all passed in every run):

     | at a time | 1 | 2 | 3 | 4 | 6 | 8 |
     |---|---|---|---|---|---|---|
     | seconds | 1,323 | 654 | 486 | 363 | 288 | 251 |
     | longest file (bots) | not timed | 114 | 119 | 111 | 121 | 152 |

   - Four is 3.6 times faster. Six saves 75 s more and eight 37 s more, while each file gets slower (the windows draw
     about one frame a second, so their waits move towards the time limits) and less of the PC is left for the user's
     app and other Workers' builds.
   - No flow turned flaky at any count, so no time limit was changed (the two flaky before this: 5).
   - `--jobs N` or `OMA_E2E_JOBS=N` says otherwise; `npm run e2e -- --jobs 1` is the old run.

3. **The PC has a fixed number of e2e slots (the default number at a time), shared by every run on it.**
   - Chosen: a lock file per slot in the temp folder holding the owner's pid, touched by the owner every 5 s; a file
     takes a slot before it starts and gives it back when it ends. A slot whose owner ended, or whose lock was not
     touched for 30 s (a killed run whose pid went to another process), is free. Two Workers running e2e at once start
     four files between them, not eight: each takes longer, neither is pushed into time-outs.
   - Slots are read and taken inside a guard (a folder only one run can make), so two runs never hold one slot.
   - A run that gave a slot back while another run waits leaves it to that run for one look (1 s), so the two share
     the slots instead of going one after the other. A run that waits says so once.
   - `--jobs 1` holds one slot at a time, any of the PC's; `--jobs 8` asks for more than the PC's and gets them.
   - Rejected: a lower default for everyone (slower for the common case of one run); no limit (three Workers would
     start twelve apps at once); the pid alone as the sign of a live owner (pids are used again).

4. **The run ends with one summary line; failures print as their file ends.**
   - The line is the reporter's (`✔ 333/333 passed, 0 failed in …`) with the files and the number at a time added. A
     file without a summary, whatever its exit code, counts as one failure and is named: it never reads as a pass.
   - An option the run does not know stops it (exit 2), as a file name it does not know does.

5. **The two flows that were flaky before this change are fixed at their cause, not given more time.**
   - Both failed in one-at-a-time full runs of other tasks (T-0563, T-0578) and passed alone; neither failed in a
     parallel run here.
   - The result card's Changes button (T-0546): the files are read from git after the card is drawn, and the chat's
     redraw key did not hold them, so the button waited for some other change in the chat. A fault of the app, not of
     the flow: the key now holds what the buttons are drawn from (`diffKey` in `src/shared/resultCard.ts`).
   - The Telegram plan approval: the flow checked for the card's edit right after the result arrived, but a press that
     lands while the plan's own send is still being answered settles the card after the result already queued. The
     order of the two was never promised; the flow now waits for the edit as it waits for the result.

6. **The one flow that failed in a parallel run is fixed in the app: the mascot reads the floor again when a panel's fold ends.**
   - Seen once in seven full runs, with a second run sharing the PC's slots: at 900 px the mascot stood on a slope
     where the folded sidebar's edge had been (x 264, 24 px from it), not on the floor.
   - The mascot read the floor again on a timer after the fold (350 or 400 ms), on the assumption that the panel's
     300 ms transition began with the fold. In a window that draws a frame a second it begins a frame later, so the
     folded panel still counted and nothing read the floor again. It now also reads it on the panel's own
     `transitionend` for `visibility`, the moment it stops or starts counting.
   - Rejected: a longer timer (any length loses to a slow enough frame) and a longer wait in the flow (the mascot
     would still stand off the floor on a busy PC).
   - Rejected: longer time limits for all flows; a retry of failed flows in the runner (it would hide such faults).
