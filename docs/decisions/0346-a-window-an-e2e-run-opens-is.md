346. **A window an e2e run opens is never seen and never takes the focus** (T-0285; brought back from the backup branch's #328).
   - `test/e2e/no-dialogs.cjs` makes every window of a test launch fully transparent, without a taskbar button, with `focus()` doing nothing and `show()` showing it inactive; the tests drive the page through the debugging port, so nothing else changes.
   - The screen comparison keeps its window drawn, off the screen (`still.cjs`), and now moves it there after the app has placed it where the last run left it.
   - Rejected: a hidden window (Chromium stops drawing and throttling changes what the flows see).
