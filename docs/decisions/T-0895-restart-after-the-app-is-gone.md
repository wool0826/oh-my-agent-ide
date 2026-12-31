# T-0895: An e2e restart waits until the old app is gone

The full run on `main` failed once with "The window did not come back" after `app.restart()`. The user asked for the cause to
be repaired. The choices below were not the user's.

1. **`restart()` and `once()` start the next app only when the old one's process, port and profile lock are gone.**
   - Cause: `endApp()` went on 3 s after the kill, gone or not. On a busy PC a killed app took up to 16 s to end (95 of 420
     restarts still found its port or lock held); an app started before that gets no DevTools port and is never found.
   - Under the same load the old harness failed 6 of 175 restarts, this one none of 280.
   - None of the merges of that run caused it: the harness was the same before them, and the wait is from 2026-11.
   - Rejected: a longer wait for the new window (it never gets its port), a second try (hides it), and a new port for each
     start (the profile's lock would still be held).
2. **What is waited for is what the new app needs, for at most 40 s, and a failure says so.**
   - A child process that keeps the port for good (T-0675) now fails with those words, not with a missing window.
3. **`app.click` looks whether a decision card takes answers and clicks it in one call.**
   - Found while checking: a card uncovered between the two calls (Settings closing) dropped the click, and the update flow
     failed once. Rejected: a second click when nothing happens (it could answer the next card).
4. **The end of a flow keeps its short wait.** Nothing starts on that profile again.
