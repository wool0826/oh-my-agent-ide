# T-0643: Copies of a rule that had drifted apart, outside the refactoring steps

The user chose to align the behaviours that differ between copies of the same rule. These six lie outside the
refactoring steps, so each is a small fix; where two copies met in the changed lines, one now uses the other.

1. **An answer that reaches a Worker late says whose it is.**
   - `lateAnswer` in `src/shared/awayMode.ts` writes the message sent when a question is answered after a restart. One Away gave comes from the Dispatcher, with its reason; before, every late answer was "[User answer]".
   - `answerForWorker` gives the wording for this path and for a question still waiting. An answer from Away's own rules is now marked too, as the user did not give it either.
2. **A deadline's chat line shows its answer by the same rule as a user's answer.**
   - It uses `shownAnswer`, so a card with several questions reads "L3 A · L4 Y" and not the text meant for the agent.
   - The "auto: deadline" mark stays out of the line, which says "Deadline" itself.
3. **`stripAnsi` in `src/shared/runOutput.ts` cleans the merge queue's test output as it does a dev server's.**
   - It also takes titles and links that end with ESC `\`. Before, such a link could take the lines after it, up to the next BEL.
   - Left: the colour-code patterns in `prchecks.ts` and `ciBaseline.ts`. They read CI logs and belong to a later step of the plan.
4. **The dry run on a bot card writes time and size as the bot's run list does.**
   - It uses `runSecs` and `byteSize`: "5.0 MB" and not "5120.0 KB", and no decimal from ten seconds on.
5. **State files wait for another program as `state.json` does.**
   - `renameFile` and `replaceFile` in `src/main/util.ts` hold the retry. The chat and finished-task files, files set aside, the way back to version 1 and the daily backups use them.
   - Left: preview thumbnails. They are no state, and are made again.
6. **Memory sync runs git with the environment repositories are added with.**
   - `gitEnv` also turns off Git Credential Manager's window. Before, only the terminal prompt was off, so a background sync could open a sign-in window.
   - Stored credentials work as before; without them the sync fails and says so.
