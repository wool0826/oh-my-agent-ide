# T-0392: Worker compaction at 250K, a 1-hour cache and the compaction turn

1. **A Worker is compacted in the middle of its task once its context passes 250K** (`WORKER_COMPACT_AT`, changes T-0337 2, user's choice).
   - Claude Code does it by itself: the Worker window (`autoCompactWindow`) is 250K plus its 33K reserve, 283K. The app still never compacts a Worker between the turns of a task, and the task's record is given back after the compaction (T-0337 3, 4).
   - Why: since T-0337, 9 of 38 tasks grew past 250K (up to 358K), and a step there cost 40% more than before (T-0386 F4).
   - The Workers screen's context meter reads against 250K, the point it compacts at, not the 283K window.
   - Rejected: the app compacting at a task boundary such as a CI wait. Claude Code's own compaction already comes with the task record, and the app has no reliable boundary inside one long turn.

2. **The compaction before a new task starts from 100K, not 60K** (`WORKER_TASK_COMPACT`, follows 198 and 90).
   - A compacted Worker's next step measured 43K to 68K (median 57K; T-0386 F2), so from 60K a compaction freed almost nothing, and 5 of 32 freed less than 40K.
   - Routing follows the constant: a Worker is said to be compacted before the task from 100K, and its cost starts at 2 there.

3. **Workers use a 1-hour prompt cache for their main conversation, on every kind of account** (`CLAUDE_CODE_PROMPT_CACHE_TTL=1h`, reverses 90's 5-minute cache).
   - Since T-0337 a Worker waits 5 to 60 minutes (CI, e2e, subagents) before 2.7% of its steps, against 0.25% when 90 was measured, and each such pause wrote its whole context again (176K at the median).
   - Replayed over 2,777 Worker steps since T-0337 at list prices (input 1, 5-minute write 1.25, 1-hour write 2, read 0.1): 9% less with the 1-hour cache, 7% less with the 250K cap of 1.
   - The variable, not `FORCE_PROMPT_CACHING_5M` removed alone: unset, Claude Code picks 1 hour only on a subscription within its limits and 5 minutes on an API key. Subagents keep Claude Code's default.

4. **A turn the model speaks in is never the app's `/compact`** (T-0386 F1).
   - A resumed session first answers the notice of a shell the last session left. That turn ended while a `/compact` waited, so it was taken for the compaction: logged as failed, and the held task message went out. The real compaction followed and gave the new task's empty record back with "go on, do not start over".
   - Now a turn is the compaction's when Claude Code says something only the app's compaction says: a `manual` boundary in any turn; a compaction result status, its `<synthetic>` text about compacting, or a local command's output only in a turn the model has not spoken in (Claude Code's own compaction in the middle of the model's turn says the same). A turn where the model said nothing at all is still the compaction's, so a `/compact` that ends with nothing recognisable cannot hold the task message forever.
   - Otherwise the `/compact` is still to come: the turn counts as queued, so the Worker stays busy and no task is settled.
   - A Stop in that turn drops the queued `/compact`: it is reported as failed and the held task message goes out, as a Stop during the compaction itself does. A usage limit in that turn moves the session, and the `/compact` is asked again on the new account before the task message.
   - Rejected: telling the notice apart by its text. Claude Code may start other turns by itself (a background agent ending), and its wording changes.

5. **Low findings of T-0386 are left as they are.**
   - F3 (the size right after a compaction is the summary's only), F6 (routing's context cost) and F7 (no log line when a session errors mid-compaction) are minor and not asked for. F8 is about reading the data.
