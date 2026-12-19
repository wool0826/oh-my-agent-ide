# T-0484: Dispatcher queue tools (reorder_queue, schedule_task, create_chain)

1. **reorder_queue makes the user's own queue moves (11B), not a new order of its own.**
   - position and before_task_id become a drop before a task, priority urgent the "next" move (first of all,
     always pinned, so later tasks do not pass it), normal takes the pin off (shared/queueTools.ts → shared/queue.ts moveQueued). The queue in the window
     already draws that order, so no screen element was added.
   - Only tasks in the line for a slot have a place. A blocked, held or limit-waiting task only takes urgent (the
     pin), so nothing starts before its after_task_id merge and an account-pinned task still waits for its account.
   - Rejected: a numeric priority field (a second order beside the user's ranks and pins).

2. **schedule_task holds the task until its start time; the time then releases it like the user's go.**
   - It reuses the hold of T-0400 plus a `startAt` field: no Worker, no slot until then; with after_task_id it
     also waits for the merge. The user can start it early from the queue; stampQueued and startHeld clear the time.
   - Times are local ("YYYY-MM-DD HH:MM", "HH:MM" = the next such time), refused when past or over a year ahead.
   - The main process looks again at the next start, at most every minute (a sleep or clock change is caught),
     and at launch, so a time missed while the app was closed starts the task then.
   - cancel takes the time off and leaves the task held, so nothing starts unexpectedly.
   - A task already given to a Worker is refused: a held task has no Worker (T-0400), and a message to that Worker
     would start it early.
   - Like hold and start_task, it is only on the user's word: in a turn the user did not start it needs user_said.
   - The queue rows and the waiting card show "starts {time}" in place of "manual start".

3. **create_chain calls create_task's own hand-out for each task, after the one made before it.**
   - create_task's schema and body became shared helpers inside boardTools, so the rules (hold, account pins,
     overlap notes, Worker picks) are the same. repo, kind and topic given once apply to every task.
   - same_worker passes the first task's Worker as worker_id; when the first has none yet, the rest are not tied
     to one (each already prefers the Worker of its dependency).
   - A task that cannot be made stops the chain; the ones made stay and the result says how to cancel or go on.
   - At most 10 tasks per call.
