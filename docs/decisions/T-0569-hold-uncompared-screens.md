# T-0569: a PR whose screens could not be compared is held

The user approved the rule itself (candidate 2 of the T-0568 report): retry once, then hold the PR and ask. It changes
point 5 of T-0427. The choices below are the ones the user did not make.

1. **Each check folder belongs to one app process; a starting check clears only its own and those of ended processes.**
   - Cause of PR #536's "no picture yet": every check's worktree was in one shared folder (`<tmp>/oma-visual/`), and
     each check began by deleting all of it. An e2e run on the same machine starts an app that runs the real check, and
     its sweep deleted the installed app's worktree in the middle of the run, so the last three baselines were gone.
   - Chosen: `<tmp>/oma-visual/<pid>/…`, as the tests' worktrees already are (T-0522). Worktrees of a version before
     this, directly in the folder, are cleared only when older than twice the check's time limit.
   - Rejected: no sweep at all (a closed app's worktrees would stay for ever).

2. **The second run happens inside the check, in a new worktree, for every error but one.**
   - Chosen: the runner reruns at once; the queue's rule sees one result. "Too many files to read what it changes" is
     not rerun: a second run cannot change it.
   - Rejected: a retry counter on the queue entry (more state to keep over a restart, for the same outcome).

3. **Held means: out of the queue with the reason `visualError`, plus one card only the user can answer.**
   - Chosen: the PR leaves as it does for tests that could not run, so the PRs behind it go on. The card is the
     Dispatcher's kind with `userOnly`: Away leaves it open, and the Dispatcher cannot withdraw, edit or close it (as
     for the app update card, follows T-0519). One card per held PR; it is withdrawn when the PR is put back, taken out,
     merged or closed.
   - Rejected: keeping the PR at the front until the answer (it would block the queue).

4. **"Merge anyway" puts the PR back at the end of the line without the screen check; any other answer keeps it out.**
   - Its other checks still run (the base taken in, CI, the repository's tests and build). The mark stays with that
     entry even when the head moves; put back by hand from its row, the PR is compared again.
   - The Dispatcher is told "merged, its screens were not compared" only after the merge succeeded. The old note was
     sent before the merge was tried.

5. **A screen with no baseline is new only when the checkout does not track that picture.**
   - Chosen: the visual e2e leaves `<name>-new.png` for a screen with no baseline. Only new screens: the check passes,
     and the Dispatcher is told their names after the merge. A missing picture that git tracks in the checkout was
     lost: the check could not compare (retry, then hold).
   - Rejected: reading new screens from the run's text output (breaks with the reporter's wording).

6. **A run that stopped before its last screen could not compare, whatever pictures it left.**
   - Chosen: the visual e2e leaves `<theme>.started` when it loads and `<theme>.compared` after a flow's last screen. A
     flow that began and did not end makes the check an error, even with a new-screen picture or a diff the PR means
     (found in the self-review: such a run would otherwise pass). A script that leaves no marks is judged as before.
   - The tracked baselines are listed before the run, and a list that cannot be read is an error.

7. **A hold is about one PR.**
   - A task that opens another PR while the first is held gets a card of its own for it; "Merge anyway" on the earlier
     card does nothing.

8. **A package.json that is there and cannot be read is a check that could not compare.**
   - No package.json at all is still "no screen check" (a repository without npm). The same on the base-alone run.
