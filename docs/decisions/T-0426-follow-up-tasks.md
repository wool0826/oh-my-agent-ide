# T-0426: New commits after a finished code task open a follow-up task

1. **Instructions to a Worker whose last code task is over do not reopen it; its first new commit opens a follow-up task (`shared/followUp.ts`).**
   - Over: PR merged or closed, or done with no PR longer ago than a reopen lasts (3 days).
   - The follow-up gets a new id, `parentId` linking to the old task, and the same Worker, repository, model and account. It runs from the commit, so it has its own Running row, steps, PR and result card.
   - Opened when the Worker's shell runs `git commit` or `git push` after such instructions (seen on the tool call; the summary is cut at 140 characters, so a long command may show only at its push), not when the message is sent. An answer or a look at something makes no commit and opens nothing; a commit with no instructions (a question's turn) opens nothing either. That keeps small instructions from adding tasks.
   - It takes over the turn already running, so it does not wait for a slot: a message to an idle Worker never did.
   - Rejected: opening the task when the message is sent and dropping it if no commit follows. That would show a Running row for every question and burn task ids.
2. **A PR still open, a task that failed, and a task done with no PR in the last 3 days go on as before (reopened).**
   - "Open the PR now" adds no commit and must land on the same task.
   - Fixes inside an open PR stay on its task.
3. **The follow-up is named by `send_to_worker`'s new optional `title`, else by the first line of the instructions.**
   - The Dispatcher's instructions get one added line: the task is finished, commits open a follow-up, merged work goes on a new branch from the default branch.
   - The line is the app's note under the message, so it goes under the user's own messages too (their words stay as written, decision 230): without it a merged task's follow-up would commit on the merged branch.
   - The branch is read from git when the task opens (at once, so a report in the same turn owns its PR) and again at each later tool call, since the call that commits may switch it first. On a detached HEAD it is `agent/t-xxxx` of the new task, never the parent's merged branch.
