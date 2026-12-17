# T-0400: Held tasks start only on the user's go

1. **A held task is a queued or blocked task with `held: true`, not a new status** (follows 43, 77, T-0146).
   - It waits unassigned (`lateBind` gives `held`), takes no slot, and `waitsForSlot`, `waitsForLimit` and `startLate`
     skip it, so neither a free slot, a limit reset, a merge nor a restart starts it.
   - Being queued or blocked, everything that works on waiting tasks works on it unchanged: `cancel_task`,
     `clear_queue`, the cancel dialog, followers cancelled with it, the queue's order and pin. The flag is in the saved
     state, so a hold survives a restart; it is cleared when the task leaves the queue, like a rank or pin.
   - Rejected: a `held` status, which every status switch, label and filter would have had to learn.

2. **Held with `after_task_id`, it starts once both happened, in either order.**
   - A merge while it is held leaves it queued and held; a release while the merge is to come leaves it blocked, as any
     task with `after_task_id`. A dependency that fails or closes still cancels it (decision 92).

3. **`hold` cannot be combined with `worker_id` or `new_worker`.**
   - A Worker bound to a held task would take its next message as the start (the message paths start a queued task).
     The Worker is picked at the release, as for any task that waited; `after_task_id` still prefers its dependency's Worker.

4. **Released, it joins the line at the back.**
   - The release stamps `updatedAt`, so the task waits behind the tasks already waiting for a slot, as one queued now.

5. **The Dispatcher releases held tasks with `start_task` only on the user's word.**
   - In a turn the user did not start (Worker news, away or not), `start_task` is refused unless `user_said` quotes the
     user's earlier instruction (for example "start it once T-0012 merges"); the main process checks that those words
     appear in one of the user's chat messages (case and spacing aside), so the model cannot make them up. A turn started by a message or a card
     answer, from the desk or the phone, may release. The prompt tells it to use `hold` when the user says to queue work
     for later and never to release held tasks by itself.
   - Rejected: refusing every release while Away is on, which would also refuse the user's own message from the phone.

6. **The start controls reuse the queue's components; no new screen.**
   - A ▷ icon button on a held row (sidebar row actions, board card actions), "Start" first in the row menu in place of
     "Start next", a Start button on the waiting card, and ▷ on the Queue heading beside Clear when two or more are held.
   - The row reads "manual start" (with "· after T-x" while the merge is to come); the waiting card's pill "Manual start".
