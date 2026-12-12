# T-0337: Worker compaction between tasks and the task record

1. **A Worker is compacted before its next task, never by the app in the middle of one** (changes 79 for Workers, follows 198).
   - The between-turn rule of 79 (compact an open task's Worker past 200K) no longer applies to Workers: `compactAt` is `Infinity`. The Dispatcher keeps it.
   - The compaction before the next task (198, from 60K) is the only one the app starts for a Worker.
   - A task reopened for review comments, a CI fix or a follow-up goes on in the same conversation, without a compaction: it is the same task, and its branch and PR are what that conversation holds. A Worker with many such rounds grows until the safety net (2).
   - Rejected: a higher between-turn threshold. Any mid-task compaction drops the task's details from the conversation. The record (3) makes the rare one safe, but it should stay rare.

2. **The one mid-task path left is Claude Code's own, as an overflow safety net, at a 500K window** (`WORKER_CONTEXT_WINDOW`, follows 248).
   - Worker sessions get `autoCompactWindow: 500_000`, so Claude Code compacts mid-turn only past about 467K instead of 217K. In the logs it compacted W-17 three times in 35 minutes during one task.
   - It stays on: a turn that overflows the model's context fails, and the task with it.
   - The Workers screen's context meter reads the same 500K.
   - Codex compacts by itself and has no hooks. Its Workers get the saved record and the steps restore (3, 5), but nothing is re-injected after its own compaction.

3. **Each Worker has a durable record of its open task in `data/workers/W-xx.task.json`.**
   - It holds the task id, title, kind, repository, status, prompt (cut at 6,000 characters), steps with done times, branch, folder, PR, the open request to the Dispatcher, the Dispatcher's open question, and the last status line.
   - Written atomically and right away (no debounce), whenever the plan changes (`set_steps` / `step_done`) and before any compaction (the `PreCompact` hook and the app's own compaction start).
   - Not written for the compaction before a new task: that summary drops the finished task on purpose.
   - It sits next to the Worker's log, not in `state.json`. `state.json` saves on a 300ms debounce, and the record must survive a crash right after a `step_done`.
   - Rejected: a field on the task in `state.json`. It is the same debounced save, so it cannot cover the crash case.

4. **After a compaction the record is given back to the Worker; after a restart it goes with the resume message.**
   - For Claude, the `SessionStart` hook with source `compact` returns the record as `additionalContext`, with the task message.
   - After a restart, `RESUME_MSG` is followed by the record without the task message: the resumed session still holds it. A resume held for a free slot gets the record when it is sent, not at the restart.
   - The text names the task and branch and lists the steps as done, now, and to do. It tells the Worker to go on rather than start over, and not to call `set_steps` again unless the work changed.
   - The Worker's log gets one line: "Task record given back (T-x, steps n/m)".

5. **Steps come back from the record when the saved state lost them**: at start, and before the record is given back.
   - A task with no steps gets all of them.
   - A task with the same plan gets back the `doneAt` times the state missed.
   - A different plan is newer and is kept.
   - Giving the record back writes it again from the task, so a plan the Worker declares after that replaces the old one in the record as well.
   - A record written before the task last finished is ignored: a task reopened for review comments or a CI fix starts a new round without steps.

6. **An idle Worker whose task is still running is shown as running, with its steps.**
   - Cause of the vanishing steps: between two turns of a task the session is idle. This happens after a turn that ends to wait, and after a compaction turn. `canStop` and `workerState` then treated the Worker as idle: its row and Stepper left Running in the sidebar, the board and the Workers list until the next turn started.
   - `canStop` now counts idle + a running task. `workerState` gives `run` for it, after the stalled and failed checks.
   - A stalled Worker (idle on a running task) is listed under Running again, with its "Stalled" text, instead of in no section.
