# T-0409: steadier end-to-end flows on CI

1. **CI runs the end-to-end flows in four shards per system, not three; the step limit stays 8 minutes.**
   - About 68 flows a shard instead of 91. A macOS shard had run 73 of its 88 flows in 7.2 minutes (2 of them the
     hang below) when the limit stopped it; slow runners, the build and the launch leave too little room with three.
   - Rejected: a longer step limit alone (a hang would still use all of it, and the run takes longer).
2. **A pointer move or wheel waits at most 5 s for its answer (with a warning); a flow has its own 100 s limit.**
   - Cause of the usage widget flow running to the test's 120 s on macOS: the window is hidden, a pointer move is
     answered only with a frame, and the runner drew none, so `hover` waited for the answer with no limit and no message.
   - The wait goes on without the answer: `hover`, `drag` and the flows judge by what the page shows, and send again.
   - At 100 s the flow fails with the DevTools calls still waiting and keeps its picture, page and logs, which a test
     stopped at 120 s never did.
   - Rejected: drawing the hidden e2e window always (`backgroundThrottling`); it changes the app for the tests.
3. **Flaky flows wait for the end state, not for the way there.**
   - Decision tray (T-0254): grown when its last transition ended at its full height; a first one may end at nothing
     when the card comes a frame later.
   - A bot's tabs are clicked once drawn (`tab()` in bots.e2e.mjs).
   - The account menu's scroll is a wheel (an input, so a frame comes), turned again until the menu closes; a scroll
     set in script had no frame to fire its event on a macOS runner.
