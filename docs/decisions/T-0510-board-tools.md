# T-0510: Dispatcher board tools (broadcast_instruction, list_tasks, find_similar_tasks)

1. **broadcast_instruction reaches each task the way its state takes it, and by default skips PRs that only wait to merge (shared/taskBoard.ts).**
   - Running or waiting: a message to its Worker, as send_to_worker. Paused: the same message, held for the resume
     (T-0494). Queued, blocked or held: added to its prompt, as update_task append (T-0482), so a task with no Worker
     yet gets it. A queued task that already started once (put back by a usage limit) cannot be amended, so its
     Worker gets the message, held until it goes on.
   - A message goes only to a Worker whose current task is that task, so a Worker with a queued task chained behind
     its running one is not told twice, and the automatic-turn send limit (mayWrite) still counts each Worker. A Worker
     that asked the Dispatcher something is skipped: any message to it counts as the answer (send_to_worker), so the
     result says to answer it first.
   - pr_open is left out of the default: an instruction like "minimize testing" is for work still to do, and a
     message to a Worker whose PR waits for a merge would start another turn on it. Naming it in status or
     task_ids reaches it. Ids named alone pick those tasks in any state; a finished one is reported, not reached,
     and a named one the other filters leave out is listed as such.
   - Rejected: a confirmation step. The tool reports each task and how, and only adds to open work.

2. **list_tasks is a one-line-per-task listing, newest first, 25 to a page (up to 100).**
   - A held task shows and filters as `held`, not as queued or blocked. `open` is every task not done, failed or
     cancelled. Dates take a local day (a `to` day takes in the whole day) or an ISO time, on the created or the
     finished date (merge time first).
   - The text query matches the title only, all words, as the history search does (textSearch.ts).

3. **find_similar_tasks ranks by shared words weighted by field and rarity, plus shared files; it reuses predict_overlap's word and path rules, not the history index.**
   - Words are overlapForecast.ts targetWords; a word counts 3 in the title or topic, 2 in the scope, 1 in the
     prompt, times how rare it is among the tasks searched, so words every prompt has count for little. A file the
     description names (with its folder) that the task's branch changed or its prompt names adds 4; a bare name
     (index.ts) adds 1, as many tasks share it.
   - A task needs two shared words, a shared path, or one title or topic word that few tasks have (at most 2, or a
     tenth of them); one word alone is otherwise chance.
   - Rejected: search_history or recall. They search conversations and memory entries, not tasks, and need every
     word to match, which misses a duplicate worded differently.
