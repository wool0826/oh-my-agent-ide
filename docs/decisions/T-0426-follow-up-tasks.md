# T-0426: New commits after a finished code task open a follow-up task

1. **Instructions to a Worker whose last code task is over do not reopen it; its first new commit opens a follow-up task (`shared/followUp.ts`).**
   - Over: PR merged or closed, or done with no PR longer ago than a reopen lasts (3 days).
   - The follow-up gets a new id, `parentId` linking to the old task, and the same Worker, repository, model and account. It runs from the commit, so it has its own Running row, steps, PR and result card.
   - Opened when the Worker's shell runs `git commit` (seen on the tool call), not when the message is sent. An answer or a look at something makes no commit and opens nothing. That keeps small instructions from adding tasks.
   - Rejected: opening the task when the message is sent and dropping it if no commit follows. That would show a Running row for every question and burn task ids.
2. **A PR still open, a task that failed, and a task done with no PR in the last 3 days go on as before (reopened).**
   - "Open the PR now" adds no commit and must land on the same task.
   - Fixes inside an open PR stay on its task.
3. **The follow-up is named by `send_to_worker`'s new optional `title`, else by the first line of the instructions.**
   - The Dispatcher's instructions get one added line: the task is finished, commits open a follow-up, merged work goes on a new branch from the default branch.
   - The user's own messages go as written (decision 230), but their commits open a follow-up the same way.
   - The branch is read from git when the task opens: the commit is made on the branch checked out.
