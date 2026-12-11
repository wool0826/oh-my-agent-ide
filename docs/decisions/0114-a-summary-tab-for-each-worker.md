114. **A Summary tab for each Worker.**
    - **Why:** seeing what a Worker did meant reading its conversation, or the one-line results in the right panel. Other tools gather an agent's plan, outputs and sources in one pane.
    - **What it shows:** four totals over the Worker's tasks (tasks done, open and failed; PRs open and merged; result files; the spend estimate), then each task, newest first: its status, when it finished and how long it took, what was asked (folded), its report in full, its PR with the readiness badges and the Merge button, its files, and its spend.
    - **Every Worker has it,** also one that works outside a repository, so the Worker view's tabs now always show (Conversation, Changes for a repository Worker, Summary).
    - **No new data:** it is drawn from the tasks the app already keeps (`workerTotals`, `taskMinutes`). A PR several tasks worked on counts once; cancelled tasks are left out of the counts.
