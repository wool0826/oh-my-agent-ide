# T-0494: Pausing and resuming a running task

1. **A paused task has its own status, `paused`, not a flag on `running`.**
   - Chosen: a new `TaskStatus` that `shared/currentTask.ts` counts as open, so the Worker keeps it and takes no other task meanwhile; `shared/pause.ts` holds the rules (`canPause`, `pauseRefusal`, `markPaused`, `pauseAction`).
   - Why: every place that settles, retries or merges a task checks its status already; a flag would have to be added to each of them, and missing one is how T-0451 carried on and merged after a "pause".
   - Rejected: reusing `blocked` or `queued` (they start by themselves when a slot or the account frees up).
2. **Pausing frees the Worker slot by default; Settings → Work → "Free slot while paused" turns it off.**
   - Chosen: `markPaused` sets `slotReleased` from `pauseFreesSlot` (default on), the same field the long-wait timer uses (PR #55), so the next queued task starts at once.
   - Why: a pause is usually for hours; holding the slot idle would stall the queue.
   - With the slot freed and none free on Resume, the task waits for a slot like any queued task and goes to the back of the line; the queue order rules are unchanged (reordering is T-0484).
3. **The safe point is the end of the cut turn: interrupt, then close the session and keep its id.**
   - Chosen: `pauseTask` marks the task paused first, interrupts a busy session and closes it, so no background shell or subagent can wake it up. Resume reopens the same session id (`ensureSession`) and sends `PAUSE_RESUME_MSG`, which tells the Worker the last command may have been cut short and to check its branch first.
   - Why: a status set after the interrupt would let the turn's end settle or fail the task; marking it first makes `turnEnded`, `onStatus` and `onLimited` leave it alone.
   - Rejected: waiting for the turn to end by itself (a Worker can run for an hour).
4. **Nothing moves a paused task until it is resumed.**
   - Messages to its Worker (from the Dispatcher, a review sync, the user) are held and sent after the resume message; review feedback waits in the Worker's feedback list; `retryQueued` and the restart path skip it; its PR counts as busy, so the merge queue lets it leave as `worker` and `queueMerge` refuses it.
   - Messages the session was given but had not run (sent after a Stop, held for a compaction) are taken out of it before it closes and wait with the rest; a question the Dispatcher asked the Worker is reported unanswered. A resume that comes while the pause still waits for the cut turn waits for it.
   - Left as is: a turn that had already ended with RESULT lines when the pause cut in gives no result (the Worker reports again after the resume), and a task settled on GitHub while paused still gets the held messages on its next turn.
   - Held messages live in memory only, as every held message does today; the paused status, `pausedAt` and the session id are on disk, so a paused task stays paused after a restart.
5. **`stop_worker` is unchanged; pausing is `pause_task` / `resume_task`.**
   - Chosen: two Dispatcher tools by task id, and one Pause/Resume icon button on the running row, Board card, Worker header and Worker menu (`task:pause` / `task:resume`). The Dispatcher's rules say a stopped Worker is not paused.
   - Why: the task asked to leave `stop_worker` as it is; the button sits next to Stop so both stay one click away.
