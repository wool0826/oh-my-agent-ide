# T-0546: Review and merge from the result card

1. **The Changes button shows only while the Worker's worktree still holds the task.**
   - The Worker's Changes tab shows its current worktree, so the button (`cardDiff`) shows only when the task is that
     Worker's latest task, the Worker has a repository, and `changedFiles` is not empty. Its number is
     `changedFiles.length`.
   - It reuses the `cmp-changes` action: the Worker view with the Changes tab open, in one click.
   - Rejected: showing it on every code card. Once the Worker moves on, it would open another task's diff.
2. **The reason Merge waits is a neutral pill right after the dimmed button, with the same words as its tip.**
   - The words are the existing `pr.wait*` strings, so there is no new wording. The tip stays for focus and hover.
   - Kept beside the CI and review badges, though "Waiting: CI" can repeat "CI running". The pill belongs to the
     Merge button and also says what the badges do not, such as a Worker still at work.
   - In the queue, when the button says "In line", the pill gives the PR's place (`queuePlace`). It counts only the
     entries still in line. An entry ahead of it is not counted while its Worker's turn holds it, because the queue
     passes over that entry (`headEntry`).
3. **Only the chat card gets the run-again button, and only that button.**
   - The inbox row already has run again and its menu on hover. The chat card gets the single icon button
     (`rerunBtn`), after Changes and before Reply.
