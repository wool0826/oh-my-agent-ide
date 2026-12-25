# T-0642: One call for the small helper models

Step 8 of the refactoring the user approved. The user chose to align the places that had drifted apart: every call
respects the model's own weekly limit and accounts that are off, and has the same time limit and answer reading.
Prompts, models and the length of each time limit are as before.

1. **`helperRun` in `src/main/helperQuery.ts` makes all eight calls; `helperQuery` is its answer or null.**
   - It holds the account, session options, time limit, usage events, spend and log. What to ask, and what an answer means, stays in each feature's file.
   - `helperRun` says how a call ended, which only publishing an export needs. The other seven ask for JSON and use `helperQuery`.
   - A test fails when another file than this one and the agents' session starts Claude Code.
2. **The models stay: the Today summary and the voice correction keep Haiku.**
   - Both name their own model since they were made (T-0444, 305); T-0530 put only the other helpers on the settings' Claude model.
3. **Publishing an export says why the claude.ai account cannot run it: it is off, or at its limit until a time.**
   - The Artifact tool needs that one login, so no other account can take its place. Before, it ran on an account that was off, and failed on a held one with the session's own error.
   - Rejected: "claude.ai login needed" (the user is signed in) and "no link returned" (nothing was tried).
4. **The nightly tidy asks `helperFree`, for the model it runs on.**
   - It assigns no account. With that model held on every account, the tidy waits for the next check; before, it counted as the day's try.
5. **A helper's time limit ends the wait at once, also when its process hangs.**
   - The permission guess, the Today summary, the voice correction and publishing waited for the process to answer the abort.
   - Every call that ends late or with an error is now a warning in the log; some said nothing before. A stopped one is not.
   - Publishing removes its temporary folder with retries: the stopped process can hold it for a moment.
6. **Two e2e tests that failed in the merge queue are fixed here, though this change does not reach them.**
   - The Today flows read the clock at each launch, not once for the file: a run that passed midnight gave them yesterday's tasks.
   - The scroll flow of T-0323 checks where the message in view shows, not `scrollTop`. The browser changes `scrollTop` itself when text above the reader gets a line more, to keep the message in its place.
