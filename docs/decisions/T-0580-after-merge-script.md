# T-0580: A repository's after-merge script

1. **Only a merge the app's own merge queue makes, into the repository's default branch, runs the script.**
   - Hooked where the queue merges (`main/prmonitor.ts`: after `gh pr merge` succeeds, and after a local squash-merge).
   - A PR merged on GitHub, by someone else, by `gh` in a terminal, or found already merged when the app looks, runs
     nothing. The task asked for the narrower rule when in doubt: the wider one would run the user's command for
     changes the app never checked.
   - Local-only repositories are supported: the queue's local merge is as clear an event as the PR one.
   - The app's own repository has no such setting (`amOffered`), as it has the update card.

2. **A merge runs it at most once, and nothing waits across a restart.**
   - Each merge has a key (the PR's URL, or `local:<task>:<commit>`). The key is written to the repository's record
     and the state is flushed to disk before any file is read or the script starts; a key seen again is skipped. The
     last 50 are kept.
   - Merges waiting for their turn are kept in memory only. After a restart there is no list of merges to catch up
     on, so merges made while the app was closed (which the queue did not make anyway, rule 1) never start a row of
     runs. A run the quit cut short is not repeated.
   - Rejected: catching up on merges found at start. It is the case the task warns about.

3. **One run at a time for a repository.**
   - Merges are taken in order; the next waits until the run before it ended, and is checked again then (so a
     failure pauses the ones behind it).

4. **The approval is a copy on the repository's record, not a flag on the script.**
   - Kept: the script's id and name, the command text, the folder, where that folder was on disk, the named files'
     fingerprints (rule 5), the limit and the time. Editing the script, moving it to another folder, deleting it or
     making another script with the same text does not carry the approval over.
   - Approve sends what the pane showed (command and folder); main refuses when the script is no longer that, before
     and after it read the files.

5. **The files the command names are part of what was approved.**
   - `namedPaths`: every word of the command that could be a file, plus `package.json` for npm/pnpm/yarn/bun and
     `Makefile` for make; at most 40. For each: the SHA-256 of the file in the script's folder, and, when it is inside
     the repository, its blob (or tree, for a folder) in the default branch as merged (`origin/<default>` after a
     fetch; the local branch for a local-only repository). Any difference, a file that appeared or went included,
     is a change.
   - Not covered, and said so in the report: files that a named file imports or runs; dependencies
     (`node_modules`); programs on the PATH; environment variables; words with a variable, a glob, `~` or a quoted
     space; paths made at run time; a `cd` inside the command; what a URL serves; paths past the 40th; files over
     20 MB (told by size only); a change between the check and the start; a failed fetch (the last fetched state is
     read); an edit of the app's state file by hand.
   - Rejected: hashing the whole repository tree (every merge would change it, so it would never run unasked).

6. **When something approved changed, the failure paused it, or the day's limit is reached, it does not run and
   says so once.**
   - A "not run" block in the thread with the PR, the cause and Review (to the repository pane); the repository row
     shows a pill for Changed and Paused. One block for each cause until the user acts (the limit: one a day), so a
     row of merges does not fill the thread. The Dispatcher gets one line as an update, with no turn.
   - A change comes before a pause: it needs the approval, not Resume.

7. **Daily limit 3, 5 or 10 (5 to start); the first failure pauses it.**
   - Runs are counted when they start, for the repository, by the user's day. A run that ends with a code other
     than 0 pauses the script until Resume; one the user stopped does not.

8. **Only a press in the app window approves, approves again, resumes, sets the limit or turns it off.**
   - Those functions take a `UserPress` (`main/userPress.ts`), which only `handleUser` in `main/ipc/handle.ts` makes,
     after checking that the call came from the app window's main frame. It is known by identity, so an object that
     looks like one is refused. `test/userPress.test.ts` reads the source: nothing else mints one, and the functions
     are called from `ipc/repos.ts` alone.
   - No decision card is used, so away mode, Telegram, the Dispatcher, board tools, Workers, automations and bots have
     nothing to answer or call.
   - Rejected: a decision card with "user only" marked on it (away mode and Telegram answer cards), and checking how
     recent the last input event was (the e2e harness clicks without input events, and it proves less than the sender).

9. **The run is a shell run like the others.**
   - Same runner, output cap, stderr marks and secret handling (`main/shell.ts`); its block has the merge mark, the
     PR and today's count. Its hand-over goes to the Dispatcher only, never asks for a turn, and says the app ran it
     after the merge.

10. **Differences from the mock-up (T-0576, option A).**
    - A "not run" block also for Paused and for the limit, not only Changed: otherwise a merge would pass with no
      trace.
    - A Files row in the changed state names the files that differ: the mock-up shows only a changed command.
    - The changed folder is shown as the approved one and the new one.
    - A local merge's block shows the task's id where a PR's number would be.
