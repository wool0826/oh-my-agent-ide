# T-0495: Per-task spend and budgets

1. **The first result of a resumed process charges the task only for that turn's own tokens, unless its totals grew
   from what was counted.**
   - Cause of the $199–234 tasks (T-0446, T-0447, T-0455, T-0456 and more on W-02, W-14, W-22): a resumed session
     starts from the totals its transcript saved (SDK `total_cost_usd`), which can be older than what the app had
     counted. The old meter read any total that went down as a fresh counter and charged all of it, which is the
     whole session. W-02's transcript holds 6.1M cache reads (about $5) during T-0447; the app charged it 399M ($199).
   - A difference below the turn's own tokens (`result.usage`, main loop only) is also distrusted. The turn's tokens are
     priced at the session's average cost per weighted token (input 1, output 5, cache read 0.1, cache write 1.25).
     Its subagents are left out: an undercount for one turn instead of a whole session.
   - Every process start with a session id resets this rule (failover, restarts), not only the first.
   - Rejected: counting from per-message usage everywhere. That would need a price table in the app; Claude Code's
     own cost stays the source for every other turn.

2. **Old spend is kept and shown as unsure, not rewritten.**
   - A task counted by the fixed meter gets `spendV: 2`. One without it that has at least 100M cache reads is
     unsure: its cost gets a "?" and a tooltip, and `task_detail` tells the Dispatcher.
   - Rejected: rewriting `state.json` and `tasks-done.jsonl` from Claude Code transcripts. The app has no price
     table, and the running app owns those files.

3. **Budgets are optional: a default per task and one per day in Settings > Accounts (0 = none), and `budget_usd` on
   `create_task` for one task.**
   - Passing one marks the task's spend chip (warning colour and an alert icon) and posts one chat event and one quiet
     Telegram card (with the errors, as usage is). The work does not stop.
   - The day counts Worker turns by local date. The Dispatcher's own turns are left out, as they were for tasks.
   - Rejected for now: a decision card to stop or switch models (the proposal's step 2). The request asked for a
     warning only.
