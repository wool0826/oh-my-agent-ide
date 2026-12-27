# T-0674: the merge queue carries on stopped merges by itself

1. **Only a check that did not finish is tried again; one that finished and failed is not.**
   - Counted: a command over its time limit or ended with no exit code, a run cut off because the app closed, and GitHub checks over the queue's wait (they are waited for once more).
   - Ended from outside is read from the exit code (`src/shared/crashRecovery.ts`). On Windows a kill can also give exit code 1, which looks like a failure and goes to the Worker as one.
   - Not counted: a real failure, a command that could not start its files, a commit or worktree error, a merge the policy stopped. A second run would say the same.
   - The visual check keeps its own two tries and its own card.
   - The rules are in `src/shared/mergeRetry.ts`; `prmonitor.ts` carries them out.
2. **The count is on the saved queue entry.**
   - A restart does not start it over, so there are at most two tries until the user answers.
   - After the first one the entry keeps its place in line, with a line in the log only. Rejected: a chat line for it, as nothing is asked of the user.
3. **After the second the entry leaves with the reason it has today, and a card asks.**
   - Choices: try again, or hand it to its Worker. "Merge anyway" is added only for the e2e files of a PR, which the user could already skip (follows T-0570).
   - Only the user answers it, not the Dispatcher: it is about spending another long run.
   - The card names the test file when the last lines of the output name one that did not end.
4. **Every waiting notice of a Worker is saved, not only conflicts.**
   - They share one list, so a second kind of storage for some of them would be a second copy of the logic.
   - Handed to the Worker's session counts as delivered: the notice leaves the state, and the state is written to disk at once. Rejected: removing it when the turn ends, as a crash in between would send it twice.
   - What is kept is what happened, not the text; the text is written at delivery, so it is up to date.
5. **A notice that had to wait is checked before it goes; one sent at once is not.**
   - All kinds: the PR or branch is still open and unmerged, the task is not cancelled. A conflict: it still conflicts. A notice of the queue: the branch is not back in the queue.
   - A message of the user or the Dispatcher does not wait for that check: it starts the task, and the notice goes once the task is settled.
   - For a paused task it waits for the resume instead of being dropped, as the work is still to do.
   - When GitHub or git cannot be read, the check is repeated five times, 30 s apart, and then the notice is sent anyway: a needless message costs less than a lost one.
   - A conflict that is solved by then is told to the Dispatcher, as nobody else would ask for the merge again.
6. **`OMA_CHECK_LIMIT_MS` shortens the time limit, for tests only.**
   - The e2e flow of the limit would need 20 minutes otherwise. It is not a setting.
