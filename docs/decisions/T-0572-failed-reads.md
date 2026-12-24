# T-0572: a failed read shows as failed; Today turns at midnight

1. **A command that failed is a failed check, with the command and git's first line as the reason.**
   - `shared/checkResult.ts ranCheck` (follows T-0571, item 1): exit code 0 is found, anything else is failed, with
     "git merge-base HEAD origin/main failed: fatal: ...". The diff, repo_status and the PR comments use it.
   - Rejected: reading the output of a failed command. An empty output was what read as "no changes" and "none".

2. **The diff panel shows its error line when the base or any diff cannot be read.**
   - `main/gitdiff.ts`: a failed merge-base no longer falls back to HEAD (that hid every committed change), and a
     failed `git diff` or `git ls-files` is an error too. No common commit with the base is an error as well.
   - Nothing new on screen: the panel's existing "Could not read the diff" line, its tooltip and its retry button.
   - A file's patch that cannot be read fails the whole read. Rejected: showing the other files, which would look
     complete.

3. **The Markdown export says under Changes that they could not be read.**
   - `ExportSource.diffError`; the Changes part stays selectable in the dialog and shows "Could not read the diff" in
     place of its file count. An export with no changes still leaves the part out.

4. **repo_status names what git could not read, with why.**
   - The branch list: "could not be read (this is not "none")". A branch whose commits could not be counted is listed
     apart with its reason, and "none" becomes "none among those that could be counted". The head of the base and the
     local default branch get their own line.
   - Rejected: failing the whole tool. The parts that were read are still useful to the Dispatcher.

5. **Today keeps a failed read apart from "no summaries" and offers one button to try again.**
   - The foot shows "Summaries not read" with the reason as its tooltip; the foot's button becomes Try again while it
     shows, so there is one button, not two. The rows stand in as before.
   - A failed read is not asked again by itself (no loop); a Dispatcher edit or Try again reads again. A summary pass
     whose call fails shows the same line.
   - A pass the model failed is unchanged (T-0444): it is not a read, and Summarize again already covers it.

6. **Review comments are still handed over when the inline ones cannot be read, with that said.**
   - `shared/prComments.ts reviewBody`: the message ends with why they could not be read, that this does not mean
     there are none, and the `gh api` path to read them.
   - Unread inline comments are not marked seen, so they are sent in a later round once they can be read.
   - With no new general comment nothing is sent and the failure is only logged: a note with no comment to act on
     would start a review round about nothing. A lasting failure therefore stays unseen until a general comment comes.
   - Rejected: holding back the general comments until the inline ones read. A lasting failure would stop every review.

7. **Today looks at the date at midnight and at least once a minute (follows 0206, T-0512).**
   - The timer used `dayDate`, which is noon, so the view turned at noon of the next day. `shared/today.ts dayLook`
     waits until just past the next local midnight (`toMidnight`, the calendar's, so 23 and 25 hour days are right)
     and never longer than a minute; `dayTurned` compares the day drawn with now.
   - A timer stands still while the computer sleeps. The look every minute and the window's focus event catch a
     night slept through; the look costs one date comparison.
   - Rejected: one timer to midnight plus the focus event only, as the Files list has. A window that keeps the focus
     through the sleep would not turn.
