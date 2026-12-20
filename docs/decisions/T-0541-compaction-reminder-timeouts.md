# T-0541: Failed compactions and the RESULT reminder; timeouts on Windows

1. **A turn without RESULT that a failed compaction cut short uses a spare reminder, one per task; the task's own reminder stays.**
   - The session marks the first turn end it hands to the Worker manager after a compaction failed (`compactFailed`). This also covers the turn right after a failed `/compact` turn of its own, since that end let the held task message go out.
   - Only failures a judged turn can follow are marked: a compaction before a task, or Claude Code's own in the middle of a turn. Not marked: the app's `/compact` after a task, an idle Worker's compaction, one the user stopped, and one that then worked on another account.
   - On 12-18, T-0451's turn after the failed compaction was Claude Code answering a notice before the task message, and it used the one reminder.
   - Chosen: still remind, but from a separate set (`compactReminded`), so the reminder looks the same to the Worker and the real end of the task still has its own. One spare only, so a compaction that fails on every turn cannot remind forever.
   - Rejected: treating that turn as internal. The model did speak in it, and a real report in it would then be lost.
   - Rejected: waiting instead of reminding. The task would then sit until the stall sweep.
2. **`runLine` says when it stopped a run at its time limit (`timedOut`); callers read that, not the exit code.**
   - On Windows, `taskkill /T /F` ends the tree with code 1, which looked like a failed command, where POSIX gives null.
   - A merge-queue command that timed out is now `testsError` ("did not finish"), not a failing test handed back to the Worker.
   - A screen check that timed out is an error (it merges, as before for errors), not a diff built from the few pictures it left.
