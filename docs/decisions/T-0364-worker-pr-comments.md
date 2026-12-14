# T-0364: PR review rounds stay inside the Worker, and its own comments never come back to it

1. **A comment the Worker wrote is marked seen at intake and never sent to it; the author's login is not the test.**
   - The Worker runs `gh` as the user, so its comments carry the user's login. Filtering by login would drop the user's own review comments too.
   - A comment is the Worker's when it carries `<!-- oma-worker -->`. The Worker's prompt and every `[Review comments]` message ask for that line.
   - A comment is also the Worker's when `gh` printed its link to the Worker as the Worker posted it: `#issuecomment-…` or `#discussion_r…` in the output of `gh pr comment`, `gh api …/comments|replies`, and similar. The session watches the Worker's shell calls and their results (`shared/prComments.ts` `ghCommentUse`), and the anchors are kept on the task (`ownCommentRefs`). This works even if the model leaves the mark out.
   - Bots are still dropped by login (`isBot`), as before.
   - Rejected: dropping every comment by the user's login made during a Worker turn. A user who comments on GitHub while the Worker works would lose that comment without a word.
2. **A comment written before the Worker last read the PR's comments with `gh` is taken as handled, not sent again.**
   - Before this change, `seenCommentIds` started empty. So when the Worker waited for review comments and addressed them inside its own task turn, the first poll after its report sent all of them again as new. Each repeat started another round.
   - The task keeps, per PR, when its Worker last started a read (`commentReads`). A read is `gh pr view --comments` or `--json comments|reviews`, `gh api …/pulls|issues/N/comments|reviews`, or a GraphQL query for them.
   - The key is the PR's number. A `gh pr view` without one reads the branch's own PR and is kept under `''`.
   - Comments written before that time are marked seen. A read of another PR hides nothing on this one.
   - The time is when the call was made, not when its result came, so a comment written while `gh` ran is still sent.
   - Comments written after the read are sent, and so are comments the Worker never read.
   - Only a `gh` command at the start of a shell part counts: the same words in a commit message or an `echo` do not.
   - A call that both reads and posts counts only as the read, since what it printed is not all the Worker's.
   - What the tasks on one PR know is merged into the task that takes the next round (`adoptSeen`).
3. **A review round the app starts is the Worker's to finish: the chat gets one line when it ends, and the Dispatcher is not woken.**
   - The line shown when a round started (`ev.reviewing`) is gone from the chat. The Worker's log still says the round started.
   - The round's result is a row in the chat and a result in the inbox, with the comment count (`ev.k = 'review'`). It is handled like the result of a turn the user had with a Worker (follows T-0219).
   - The Dispatcher gets one line per task, replaced by each later round, that wakes nothing.
   - A failure still wakes the Dispatcher, and so does a request or `BLOCKED` from the Worker. So do merge-conflict and CI rounds, as before; this task is about review comments.
   - The phone and desktop notices for the result are unchanged.
4. **Known limits: the mark alone tells apart a Codex Worker's comments and any review body.**
   - A Codex Worker's shell output is not watched.
   - `gh pr review` prints no link to the review.
