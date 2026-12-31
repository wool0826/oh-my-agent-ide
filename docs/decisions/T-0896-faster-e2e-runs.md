# T-0896: E2e windows that draw every frame, and even parts eight at a time

The user picked the first bundle of the study in T-0883: draw the test windows faster, cut the flows into even parts and
run eight, lint in several threads, unit tests longest first. The choices below were not the user's.

1. **On Windows a flow's main window is shown far off the screen, fully transparent, and keeps drawing there.**
   - A window that is never shown draws about one frame a second, and every hover, drag and animation waits for one.
   - Nobody sees or meets it: no opacity, no taskbar button, never the focus (`setFocusable(false)`, so Windows does not
     make it the active window when the user closes theirs).
   - Chromium's own check for covered windows is switched off for it: with the check on, it was slower than hidden.
   - The screen comparison had this for itself (`still.cjs`); both now use the one in `no-dialogs.cjs`.
   - Other systems keep the hidden window: this was only measured on Windows.

2. **A flow about the window's own place says `place: 'own'` and keeps the hidden window.**
   - The move off the screen changed what the restart flow checks: where the next start opens the window.

3. **Files are cut into parts by the time each flow took on this PC; the record is a file in the temp folder.**
   - A part aims at three and a half average flows. A fixed number of seconds cut the files ever smaller on a busy PC.
   - A flow that is not on the record still runs: every part works out the same answer from the same list, so each flow is
     in exactly one part.
   - Rejected: times kept in the repository (every PR would change them, and they differ by PC), and parts by the number of
     flows (one flow takes 1 s, another 30 s).
   - The parts of a file start together, so a run of the merge queue that is cut off still has whole files to carry over.

4. **Eight at a time on a 16-thread PC, as slots shared by every run on it, and down to two while the PC is busy.**
   - Above two, a part starts only while the processors are under 90% busy.
   - Beside a load of 5 threads, on the flows that run git and gh most: a fixed eight failed 3 of 110 flows, four none, in the
     same time (80 s and 84 s). Alone on the PC, eight are faster than four.
   - `--jobs N` is taken as said.
   - A part is short, so the merge queue's run, which has slots of its own, is soon alone.

5. **While `npm test` runs, the PC's e2e runs start no new part.**
   - A full e2e run beside the merge queue's `npm test` pushed six of its files over their 120 s (PR #635).
   - `npm test` leaves the same marker as the merge queue's own e2e run (T-0699), so the runners of older branches make way too.
     The parts already running end by themselves.
   - One `npm test` after the other could hold a run back for ever: it waits for them five minutes in all, then goes on
     beside them. A marker of an `npm test` that was killed counts no more, as its process is gone.
   - Rejected: a lower priority for the test apps (their flows then run out of time instead), and a longer limit.

6. **The app takes its DevTools port itself and the harness reads it from the app's log.**
   - The harness picked a free port and let it go before the app started. With more apps starting at once another flow's app
     took it, and the flow drove that app until its time ran out.
   - A restart no longer waits for the old port, only for the old app's end and its profile (changes T-0895, 1 and 2).

7. **Flows that measured in the middle of a motion now wait for its end; none was dropped, and no limit was raised.**
   - Found by a full run with the app's animations at a third of their speed, and by runs beside other work.

8. **Unit test files start in the order of their last times, kept in the temp folder too; lint uses up to four threads.**

9. **Settings drawn again by a state update leaves the focus in what lies over it (a colour picker, the palette, the UI values).**
   - It moved the focus to the list of panes, which an e2e flow failed on now and then on a busy PC. The Dispatcher widened
     the task for it.
   - One rule for all of them, `focusOver` in `ui/layer.ts`: whatever has the focus outside the sheet and outside the main
     window lies over the sheet. Opening Settings, or a pane by name, still puts the focus on the list.
