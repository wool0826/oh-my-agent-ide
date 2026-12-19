# T-0512: Dispatcher tools edit_summary and usage_report

1. **edit_summary corrects one of two texts: a finished task's result summary, or a topic's summary in a day's Today digest (shared/summaryEdit.ts).**
   - A task's summary can be edited only once the task has finished (done, pr_open, failed, cancelled). A running task's
     next result would replace the edit.
   - A task's change line in Today (its area and "what") is not edited on its own. It is written from the result
     summary, so a corrected summary has its topic and its change written again by the next Today pass.
   - A topic is named by its name, in any case. A task with no topic can be named by its title or its id. When a topic's name and such a title are the same, the
     topic wins. The day is
     today by default and must be one that Today keeps (the last 60 days). A topic with no summary yet gets one.
   - The text is one line of at most 400 characters, the length of a Today summary.
   - Only the text changes. `updatedAt` stays as it was, so the day the task counts for in Today and in usage_report
     does not move.
   - Rejected: editing the full report the result card shows. It is the Worker's own words, and read_result reads them.
   - Follows T-0514: the stale "branch … to merge" wording comes from local-only merges, and T-0514 handles them at the
     source. edit_summary only edits the text.
2. **Each edit keeps the text it replaced, so `undo` can put it back. A summary with edits is marked as the Dispatcher's.**
   - The 20 latest edits are kept: `summaryEdits` on the task, `edits` on the topic's note. Undoing a topic's first edit
     where there was no summary takes the summary away, and the task rows stand in again.
   - Marks:
     - In Today, an edit icon with the tooltip "Edited by the Dispatcher" goes before the topic's summary.
     - read_result shows "Summary (edited by the Dispatcher)".
     - read_worker shows "Latest result (edited by you)".
   - A new result from the Worker drops the task's edits, because the text is the Worker's again.
   - An edited topic summary stays through a Today pass that was not forced, as long as its tasks stay as they are. It
     is written again when its tasks change, or when the user presses "Summarize again".
   - A pass applies its answer onto the summaries saved when it ends, not when it began, so an edit made during the
     pass is kept.
   - The open Today view reads the day's summaries again when the Dispatcher edits one (`todayEdited` in the state).
3. **usage_report is read-only. Each task counts with its whole spend in every period it ran in (shared/usageReport.ts).**
   - A task keeps one running total (T-0495), not one per day. So a task counts in a period when it started before the
     period ended, and it was still running or last changed after the period began. A task that spans two weeks
     counts in both. The report says so in one line.
   - For today, the report also gives the exact day meter (`spendDay`), with the daily budget.
   - Periods:
     - `today` is the default.
     - `week` starts on Monday at local midnight.
     - `from` and `to` take days or ISO times, as list_tasks does. `to` is now by default.
   - Groups are by repo (the default), topic, Worker, model or account.
     - A topic follows the tasks a task builds on, as Today does.
     - The model is the task's own, else its Worker's.
     - The account is the task's pinned account, else its Worker's account now. A Worker that moved to another
       account shows under the account it is on now.
   - Up to 20 groups are listed by name. Any others are summed in one line.
   - The report lists the top N tasks, 5 by default and at most 25.
   - The budget warnings are the T-0495 marks: each task over the budget it is held to now, and today over the daily
     budget.
   - Spend counted before T-0495 that may hold a whole session's is named as unsure.
   - The Dispatcher's own spend is kept by month, so it is listed by month and left out of the totals.
