# T-0482: Amending a task that has not started

1. **The Dispatcher amends a waiting task in place with `update_task`, instead of cancelling and creating it again.**
   - It works on queued, blocked (after_task_id) and held tasks whose Worker has not got the task message yet. The task keeps its id, queue place (rank, pin, queued since), Worker and account pin, hold and after_task_id, so the tasks chained after it stay.
   - It can add to the prompt (`append`), replace it (`replace_prompt`), and change title, scope, topic, effort, skills, model and plan_first. Skills are only added; the user's skill chips in that message count as picked, not suggested.
   - Rejected: cancel and create again (loses the id and place, and cancels the chained tasks).
2. **Added text goes at the end of the prompt under a heading that says it came later and wins where it differs.**
   - The task message is built when the task starts, so the Worker reads the amended prompt with no extra message.
   - Rejected: a separate message after the task message (the Worker could start on the old text before reading it).
3. **A started task is refused, with `send_to_worker` to its Worker.**
   - Started includes a task a usage limit paused or review work queued again: its Worker already has the task.
   - Rejected: sending the addition by itself (the Dispatcher should choose the wording of a message to a running Worker).
4. **A model change is refused once the task has a Worker.**
   - That Worker runs its own model; changing it would mean another Worker, which is the pin the tool keeps.
5. **Each amendment is recorded on the task (`amends`: time, fields, added text).**
   - The chat gets an "Amended" event row, the Worker's log a line with the added text, and the waiting card an "Amended" row with the time; the request on the card already shows the new text. `task_detail` shows `amends`.
