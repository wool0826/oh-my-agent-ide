344. **Every PR of a task is a chip with where it stands, in a PRs zone of its own, open ones first** (T-0266, brought back by T-0283, option A of item 2 in the T-0261 mock-up).
   - The PRs are the task's own and every other PR named by the report the card shows (follows 343: a card lists its own
     report's links; the Worker's Tasks list reads all of the task's), once each (`shared/taskPrs.ts`); order: open, merged,
     closed, not read yet, the task's own first among equals. An open one a task opened keeps its CI and Merge beside it.
   - A PR another task opened shows that task's state (of two tasks on one PR, the one whose state was read); the others'
     states are read in the PR monitor's one GraphQL call each round, at most 30, the newest tasks' first, and kept on the
     task (`prStates`), only while not merged or closed.
   - The result card, inbox row and Worker summary draw the chips in a "PRs n" zone between Files and Links (follows 319); the
     Links zone keeps the rest. The Worker's Tasks list shows the same chips. Follows 343, which left a second PR a plain link.
   - Rejected: one gh call per extra PR (rate limit); a Merge button on PRs no task opened (the app does not watch them).
