# T-0897: One app for several e2e flows, as new for each

The user picked the second bundle of the study in T-0883: several flows use one app instead of each starting its own, with
the state put back in one place in the harness. The choices below were not the user's.

1. **Between two flows the app's main script is loaded again in the same Electron process, on the next flow's profile.**
   - `test/e2e/sharedApp.cjs` ends all that the run made (windows, programs, timers, requests, listeners, IPC handlers, tray,
     page storage), then imports `dist/main.mjs` as a new module. Every flow gets a real start of the app: `boot()` runs, with
     its own settings, files and environment.
   - Rejected: reloading only the page and putting the state back piece by piece. The app keeps state in many modules;
     each new one would have to remember its reset, and only flows with default settings could share.
   - The app has no line for it, so what the tests run is what ships.
   - What a run that is over still does is known by its async context (`AsyncLocalStorage`) and comes to nothing.

2. **A flow that ends or restarts the app says `own: true`; the harness throws when one without it calls `restart()` or `once()`.**
   - Chromium switches, a preload of its own, `place: 'own'` and a packaged app get their own process by themselves.

3. **After a failed flow the process is ended, and an app that died, does not answer in 15 s or draws no frame in 5 s is replaced by a new one.**
   - Tried on purpose: a flow that fails, one that kills the app, one that closes its window. The next flow passed each time.
   - No frame: seen once in several thousand flows, beside a load; not seen again in 1,120 flows made for it, so its cause is not known.
   - The run says each replacement (`ℹ start again:`), also when everything passes.

4. **Three parts for every four threads run at once, twelve on a 16-thread PC (changes T-0896, 4), and a part aims at five average flows.**
   - A shared start costs a third less processor time over eight files: 98 s at eight without sharing, 75 s with it, 66 s at twelve.
   - Sixteen kept the PC at 98% and one flow ran out of time.
   - The rules for a busy PC and for `npm test` are those of T-0896.

5. **At most four parts of one file run at once, eight when no other file is left.**
   - Twelve parts of the merge queue's file, which runs git and gh hundreds of times, held each other up: one flow ran out of
     its 20 s in three of four runs, and once in ten after this rule (the merge queue's own run of PR #637).
   - That flow had one wait for five screen checks and two merges in a row, 6 s of work alone and over 20 s on a full PC. It now waits
     for each step, as do two more flows of that file with such a row. Beside a load of eight threads the file failed in three of five runs
     before that and in none of five after it. In a full run no other wait for work took more than half its limit.
   - Rejected: a longer limit.

6. **`--reverse` runs the parts, and the flows in each, last to first.**
   - It found one flow that counted on being the first of its file (Telegram), which now counts from where it began.

7. **Settings drawn again by a state update finds the focused control again when that has neither an id nor an action.**
   - The button of a list, of a stepper, of the font list and of the UI values lost the focus to the list of panes; the reversed run
     failed on it once. The Dispatcher widened the task for it, as in T-0896, 9.
   - One rule, `sheetSelector` in `shared/focusKey.ts`, which also took over the two kinds `settings.ts` knew. A flow looks at every
     control of every pane, so a new kind without a name fails.
