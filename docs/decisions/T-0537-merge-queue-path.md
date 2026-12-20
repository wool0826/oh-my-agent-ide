# T-0537: Worker merges go through the merge queue

1. **A Worker's own PR merge command is refused when its task can be queued (follows T-0522).**
   - `gh pr merge`, `gh api -X PUT …/pulls/N/merge` and the GraphQL merges (the `ask.merge` matcher) are denied before the permission mode applies (`selfMergeHook`, then `permissionHandler`; a Codex Worker's approval is declined). The reason tells the Worker to call `request_merge`.
   - It applies to a task `request_merge` takes (`mergeRefusal` is null: a code task on its own branch in a registered repository). Any other task's merge still goes through the always-ask merge rule as before.
   - It applies whatever the merge rule's switch, grants or Away say. The audit (T-0535 #2) found the screen check never ran because Workers merged with `gh pr merge`, which the task text ("squash-merge it yourself") and a switched-off merge rule let through.
   - Rejected: only rewording the prompts. The Worker prompt already said "never merge yourself" and was overridden by the task text.
   - The user's merge buttons and the auto squash-merge rule are unchanged. Finished work is still merged without asking, through the queue.

2. **The Dispatcher reads "finished work is merged" as "tell the Worker to merge".**
   - Rule 23 says a rule or memory that finished work is merged means saying to merge, and never "merge it yourself".

3. **A merge its Worker asked for is held, not dropped, when that Worker's next turn starts (T-0535 #7).**
   - After a step's reads from GitHub or git, `turnOn` (`shared/mergeQueue.ts`) is checked again:
     - `held` if the entry was requested and its own task is in a turn again. The entry keeps its place and the next one goes first.
     - `busy` if another task's turn is on the same PR or branch. The entry leaves with `worker`, as before.
   - Before, the PR path counted the requesting task itself as busy, so a follow-up that began while `gh` was running took the PR out.
   - The PR path and the local path now share one rule.

4. **The visual baselines were updated for the 14 screens that #474 and #482 changed on purpose.**
   - chat, rail, palette: the task id chip from #482. board, monitor, bots, bots-script: the folded top strip from #474.
   - Each diff was checked against the audit's pixel counts, and the pictures were looked at.
