# T-0714: The title of a local-only squash merge

1. **The title is the subject of the branch's first commit of its own.**
   - Its own: on the branch's first-parent line, no merge commit, and not one an earlier task on the same branch had merged already (a follow-up may go on with its parent's branch).
   - The Worker writes it in the repository's commit language, and it is in git: it needs no saved state and holds when a merge is tried again or the app restarts.
   - Rejected: a title argument on `request_merge`. The title would have to be kept on the queue entry through a hand-back, a hold and "Merge anyway", and a merge the user queues has none.
   - Rejected: the last commit, which is mostly a fix from the review.
2. **A subject that names no change is passed over; the task's title is the last resort.**
   - Passed over: an empty one, `fixup!`, `squash!`, `amend!`, and `WIP` alone or as a mark (`WIP: …`, `[WIP] …`).
   - The language is not checked: a repository may have commits in another one.
3. **The Worker hears of it in the task message of a local-only repository (`localTaskLines`), before its first commit.**
   - Rejected: the tool's description, which it reads too late to name the first commit.
4. **`Task: <id>` stays the last line of the message.**
   - A merge is found again by that line (restart, revert), by its patch-id or by the task's record, never by its title. The title shows only as text in the repository's status.
