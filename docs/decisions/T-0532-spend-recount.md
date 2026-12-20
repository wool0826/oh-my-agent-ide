# T-0532: Recounting spend counted before T-0495

1. **Old spend is recounted once from Claude Code's transcripts, inside the app, a minute after launch (changes T-0495
   decision 2).**
   - The user approved correcting the records, which T-0495 had chosen to keep as they were and mark as unsure.
   - The running app owns `state.json` and `tasks-done.jsonl`, so the app makes the change itself. It edits the tasks in
     memory and saves them the usual way: a changed task is appended to `tasks-done.jsonl` again. A script run beside
     the app would have its edit written over.
   - It runs a minute after launch, out of the way of the first turns, and reads the files as a stream. On this PC
     that takes about 15 s for 500 transcripts (2.8 GB).
   - Rejected:
     - A state-format migration (`shared/migrate.ts`): its steps are pure and run while the state loads, which would
       block the start on reading gigabytes.
     - Estimating from the stored totals alone: they cannot be split into turns.

2. **Tokens come from the transcripts; the price comes from the stored record.**
   - Each assistant message's `usage` is counted once, by message id. Claude Code writes one line per content block.
   - Subagents' transcripts (`<session>/subagents/*.jsonl`) are counted too.
   - A compaction leaves only its `preTokens`. Those count as uncached input. With that, T-0525's recount comes to
     1.04 times its fixed-meter weight; without it, 0.2 times, so a short task right after a compaction came out
     several times too low.
   - The cost is the recounted weight (input 1, output 5, cache read 0.1, cache write 1.25, as in T-0495) at the
     stored record's cost per weight. That record is mostly the session's own totals, so its rate reflects that
     session's mix of models. The app still has no price table (T-0495).
   - Checked against the 30 tasks of the fixed meter: tasks that had finished came out at 0.93–1.17 times their stored
     weight.

3. **Messages go to the task the Worker was on then: the last mark before them.**
   - A mark is one of:
     - the `[Task T-…]` prompt in the transcript, which is when the Worker got it;
     - a line of its log that names the task (steps, result);
     - the `[Task T-…]` the log got at hand-over, but only when the prompt follows within 10 minutes.
   - The hand-over line comes before the compaction that makes room for the task. That compaction is charged to the new
     task, as the fixed meter does.
   - A task that waits for another (`after_task_id`) is handed over long before it starts. Its hand-over does not
     count, so the review fixes in between stay with the earlier task (self-review finding).
   - Only project folders under the app's current home that end in a Worker id are read.
   - Rejected: task time windows (`startedAt` to `finishedAt`). Review rounds come after `finishedAt`.
   - Known limit: review comments that arrive after the Worker took the next task count for the next one.

4. **The recount replaces a stored count only when the count is more than 1.5 times the recount. Every task looked at
   gets a `spendFix` mark.**
   - Kinds of mark:
     - `fixed`: replaced, with the old count kept in `was`.
     - `kept`: the old count was right.
     - `none`: there was nothing to recount from, such as a transcript cleaned up or a Codex Worker. The count stays
       and is still shown as unsure.
   - This makes the run idempotent: the next launch has nothing to look at, and no copy is made again.
   - `spendV: 2` records, from the fixed meter, are never read or changed.
   - Some tasks are left for a later launch:
     - A task at work (running, waiting, paused) is left unmarked.
     - When no transcript could be read at all, nothing is marked.
   - Only messages up to the start of the run are counted. A turn charged during the run is added on top of the
     recount.
   - A message written over several lines counts once, with its largest figures.
   - A task marked over its budget only because of the old count loses that mark, so a real pass is told again.
   - The changes are worked out in full, then `state.json` and `tasks-done.jsonl` are copied to
     `data/spend-before-T-0532-<time>/`, and then the changes are applied together. With no copy, nothing changes.
