# T-0364: PR review rounds stay inside the Worker, and its own comments never come back to it

1. **A comment the Worker wrote is marked seen at intake and never sent to it; the author's login is not the test.**
   - The Worker runs `gh` as the user, so its comments carry the user's login. Filtering by login would drop the user's own review comments too.
   - A comment is the Worker's when it carries `<!-- oma-worker -->`. The Worker's prompt and every `[Review comments]` message ask for that line.
   - A comment is also the Worker's when `gh` printed its link to the Worker as the Worker posted it: `#issuecomment-…` or `#discussion_r…` in the output of `gh pr comment`, `gh api …/comments|replies`, and similar. The session watches the Worker's shell calls and their results (`shared/prComments.ts` `ghCommentUse`), and the anchors are kept on the task (`ownCommentRefs`). This works even if the model leaves the mark out.
   - Bots are still dropped by login (`isBot`), as before.
   - Rejected: dropping every comment by the user's login made during a Worker turn. A user who comments on GitHub while the Worker works would lose that comment without a word.
2. **A comment written before the Worker last read the PR's comments with `gh` is taken as handled, not sent again.**
   - Before this change, `seenCommentIds` started empty. So when the Worker waited for review comments and addressed them inside its own task turn, the first poll after its report sent all of them again as new. Each repeat started another round.
   - The task keeps when its Worker last ran a read (`gh pr view --comments` or `--json comments|reviews`, `gh api …/comments|reviews`, a GraphQL query for them) as `commentsReadAt`. Comments written at or before that time are marked seen.
   - Comments written after the read are sent, and so are comments the Worker never read.
   - A call that both reads and posts counts only as the read, since what it printed is not all the Worker's.
   - What the tasks on one PR know is merged into the task that takes the next round (`adoptSeen`).
3. **A review round the app starts is the Worker's to finish: the chat gets one line when it ends, and the Dispatcher is not woken.**
   - The line shown when a round started (`ev.reviewing`) is gone from the chat. The Worker's log still says the round started.
   - The round's result is a row in the chat and a result in the inbox, with the comment count (`ev.k = 'review'`). It is handled like the result of a turn the user had with a Worker (follows T-0219).
   - The Dispatcher gets one line per task, replaced by each later round, that wakes nothing.
   - A failure still wakes the Dispatcher, and so does a request or `BLOCKED` from the Worker. So do merge-conflict and CI rounds, as before; this task is about review comments.
   - The phone and desktop notices for the result are unchanged.
4. **Known limit: a Codex Worker's shell output is not watched.** For it, only the mark tells its comments apart.
