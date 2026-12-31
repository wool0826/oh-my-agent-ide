# T-0857: E2e windows that hang at start

The user asked for the cause, a log of what the page waits for, one more start, and the failing tests by name in the merge
queue's message. The choices below were not the user's.

1. **E2e apps start with `--disable-renderer-backgrounding`.**
   - Cause: Chromium holds back the page of a hidden window as background work. On two busy processor cores a start took
     12 to 52 s as it was and 2 to 16 s with the switch, faster in each of 12 pairs; with eight starts at a time beside the unit tests, 18 of
     1,406 starts failed without it and none of 1,663 with it.
   - Which means Windows is told to do so was not found: the page's priority class reads as normal both ways.
   - The app itself keeps Chromium's default: a window in sight is not held back, and a hidden one should leave the
     processor to others.
2. **Only a hang is started again, once, on a new profile.**
   - A hang: the app runs, and its page is still loading, took over 10 s to load, or does not answer.
   - Not one: the app ended, or its page loaded in time and drew nothing. That is an error of the app and fails at once.
   - A new profile, as the first start may have changed the old one (files moved or brought up to date).
   - Rejected: a longer wait, as a page that never comes would only fail later.
3. **A second start shows in the run's output also when the file passed.**
   - Lines that begin with `ℹ start again:` go through the reporter and the runner, so hangs that come back are seen.
4. **A flow's test limit is 290 s, its own limit stays 100 s.**
   - The limit covers two starts at their longest, which only a hung start uses.
5. **The queue's message lists at most 40 failing tests, above the last lines.**
   - The same reader and list as the repair task of a full run (follows T-0675).
