# T-0545: one rule for task state

1. **A task's state on screen comes from `taskPhase` in `src/shared/taskPhase.ts`.**
   - Phases: run, ask (waits for the user), asked (waits for the Dispatcher), paused, queued, review, merged, done, failed, stopped. A pending decision wins over running; a failure still reads as a failure.
   - Today's row state (`rowState`), the chat's hand-out rows (`handoutState`) and the task icon (`taskGlyph`) are mapped from it, and `test/taskPhase.test.ts` holds the state table they must agree on.
   - Why: the UX audit (T-0544 item 2) found a task waiting on a decision drawn as Running on Today, because each screen had its own status switch.
   - A pending decision wins over every state but failed and stopped, as in the hand-out rows before (a CI question on an open PR reads as ask).
   - Two task icons follow the phase: a task waiting for the Dispatcher shows the wait icon (as its Worker does in the sidebar), and a PR closed or merged while the task was still `pr_open` shows done instead of the PR icon.
   - Rejected: replacing `workerState` too. It describes a Worker (stalled, archived, idle), not a task, and already agreed.
2. **Today shows a task waiting for the user as "Needs your decision" and a paused one as paused.**
   - The Running block keeps them (they are in progress, as on the sidebar) with the ask or idle icon and the sidebar's words, and the tile and card counts get an ask and a paused count.
   - A paused task was counted as done before; it now joins the Running block, as the sidebar lists it.
3. **The sidebar keeps a Worker a decision waits on under Running as well as under "Needs your decision"** (the user's choice; keeps T-0416).
   - Its Running row reads "Needs your decision", the same words as the decision row, and keeps its steps and Stop/Open.
   - Rejected: listing it under the decision only, as the Board's Working column does (T-0352). The sidebar would lose its steps and buttons while it waits, and Running would no longer be complete.
4. **A finished task's plan is complete: `setStatus` to `pr_open` or `done` marks the steps left unmarked as done.**
   - The PR monitor's merge or close now sets `done` through `setStatus` too, so a plan of a CI or review round reads done at the merge.
   - Why: Workers often finish without marking the last steps, so the Worker screen showed "1/4" beside an open PR. Marking them in the data means the sidebar, the cards, the inspector and the Dispatcher's `list_workers` all read the same thing.
   - A failed, stopped or paused task keeps the step it stopped at. Tasks finished before this change keep their saved steps.
   - Rejected: drawing a finished plan as complete on each screen. Every place that draws the steps would need the same exception.
