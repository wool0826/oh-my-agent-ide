# T-0536: read_files pattern search off the main thread

1. **A read_files pattern is searched on a worker thread and stopped after 5 s.** (follows T-0529)
   - What: each pattern item's lines are sent to a `worker_threads` Worker (`main/agents/patternSearch.ts`). If it
     has not answered within `PATTERN_TIMEOUT_MS`, it is terminated and the item answers
     `the search for /…/ was stopped after 5 s; use a simpler pattern`. The other items answer as usual.
   - Why: a pattern that backtracks catastrophically, such as `(x+x+)+y`, ran synchronously in the Electron main
     process and froze the window, every Worker and the Dispatcher. On 29 characters it took about 12 s (T-0535
     audit, bug #1). V8 can interrupt a regex in progress only by terminating the thread it runs on.
   - Rejected:
     - A linear-time engine such as RE2: a native dependency for every platform, and the JavaScript syntax the tool
       promises would change.
     - A "safe regex" check before running: heuristics miss patterns and refuse harmless ones.
     - A child process: slower to start, and a thread is enough to be interrupted.
2. **The thread runs `matchHits`' own source (`toString()`), from an eval'd script.**
   - What: `shared/multiRead.ts` keeps the search as a self-contained pure function, used by the unit tests and by the
     thread alike.
   - Why: there is no extra build entry or packaged file to find at run time, and only one copy of the search exists.
   - Rejected: a separate bundled worker file, which needs a new `build.mjs` entry and a path that holds in the asar.
3. **One short-lived thread per pattern item, at most 4 at once across all Workers; the 5 s count from the thread's
   start.**
   - What: a thread starts for each pattern item and ends with it. Searches past the fourth wait in line. The
     thread says when it is up, and only then does its time limit start.
   - Why:
     - Starting a thread costs about 20 ms, which is small next to a Worker turn, and nothing stays to clean up after
       a stopped search.
     - The cap means 12 runaway items from several Workers cannot take every core.
     - A busy app that is slow to start the thread does not blame a sound pattern.
   - Rejected: a pooled thread, which must be restarted after each timeout anyway.
