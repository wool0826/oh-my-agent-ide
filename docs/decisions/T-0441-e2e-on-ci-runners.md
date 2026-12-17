# T-0441: e2e flows that failed only on CI runners

1. **The harness sizes the window along with the emulated page.**
   - The resource chip flows (T-0411, T-0412, the chip and its popover) failed with the chip hidden as cut: a runner's
     1024×768 screen kept the window at 1024 while the page was emulated at 1320 or 1440, and the title bar area
     beside the window buttons (`env(titlebar-area-*)`, styles.css `--strip-end`) follows the real window, so the top
     bar's strip lost about 450px. The app is right: a real page is never wider than its window.
   - `size()`, `shot()` and the launch's widening set the window to the same size through `e2e:window` (`size`, as
     `setBounds`; `setContentSize` left the area where it was on Windows). The area does not follow a window resized
     while the page is emulated, so the emulation is cleared first and set again once the area has followed (the
     buttons' width measured at launch, 5 s at most).
   - `size()` now waits for the resize event at the new size (`__e2e.resizedTo`), not any resize event: the window
     passes through other sizes on its way.
   - Rejected: a narrower chip or a lower expectation in the flows (they check what a user sees), and overriding
     `--strip-end` from the harness (it would hide the real rule).
2. **Flows that check motion turn it on themselves.**
   - Runners ask for reduced motion, and the app then stops the Worker ring's spin and the working bot dot's pulse,
     as it should. The ring flow and the folded Bots dots flow (T-0408) set `prefers-reduced-motion: no-preference`
     first, as the other motion flows already do; the dots flow still checks the reduced case.
3. **The context menu over the decision tray waits for the tray's height on the column.**
   - With no motion, a hidden window may draw no frame for a while, so the resize observer that writes `--tray-at`
     (tray.ts `floatTray`) had not run when the menu was placed. A visible window draws within a frame, so the app is
     unchanged; the flow waits for `--tray-at` to match the tray before it opens the menu.
4. **No change for terminal.e2e.mjs.**
   - It takes about 70 s here with or without the runner's conditions, and none of its flows waits out a limit. The
     8 minutes was the CI job's limit for a whole shard, and that CI is gone (T-0438).
