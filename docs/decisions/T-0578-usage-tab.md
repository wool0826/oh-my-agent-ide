# T-0578: The Monitor's usage tab

1. **One reading feeds the usage_report tool and the usage tab.**
   - Chosen: `usageData()` in `src/shared/usageReport.ts` reads a period once; `usageText()` writes the tool's answer from it and `usageTab()` the tab's figures. Main reads it in one place (`src/main/usageRead.ts`).
   - Why: two readers of the tasks would drift apart; a test holds the two results against each other.
   - Rejected: the tab summing `S.tasks` in the window (a second rule, and every state push would carry the work).

2. **The tab reads over IPC (`usage:report`), not from the pushed state.**
   - Chosen: the window asks when the tab opens, when the period changes and, while it is open, at most every 3 s after the tasks change.
   - Why: a read that fails can be shown as failed with a button to read again, instead of looking like an empty period.
   - The tables carry at most 50 rows (`TAB_ROWS`) and one row that sums the rest, cut in main, so 30 days with thousands of tasks open as fast as today.

3. **The tool gets the `7d` and `30d` periods and keeps its groups.**
   - Chosen: `7d` / `30d` run from local midnight 6 / 29 days ago to now (today included); `week` (from Monday) stays. The tab offers today, 7 days and 30 days.
   - Rejected: a `kind` group for the tool: the task leaves the tool's answers as they are.

4. **A task's kind is read, not stored.**
   - Chosen: `kindOf()` applies `natureOf()` (shared/taskEffort.ts, the rule that sets a new task's effort) to what the task keeps: kind, title, role, plan-first and mock-up. It is design work when it ran on the design model (its own or its Worker's) and that is not the Workers' default model too.
   - Old tasks: read by the same rule from their kind and title, so they are grouped too; nothing is migrated and no task lands in an "unknown" group.
   - Rejected: storing the kind on new tasks only (old tasks would all be "unknown", and a changed rule would leave two truths).

5. **The cost card says "Whole-task cost".**
   - Chosen: the label, with the count of tasks beside it and "API-equivalent estimate" as its tooltip. A task counts with its whole cost in every period it ran in.
   - Rejected: "Cost" (reads as the spend within the period); a sentence under the card (no explaining text in the UI).

6. **Account limits come from the account windows the window already has.**
   - Chosen: the 5h / 7d cells read `S.accounts` as the usage popover does (a ChatGPT plan's windows by their real length, none for an Ollama server); only the cost by account comes from the reading.
   - A window with no figure shows the hatched bar and "No figure", never 0%.
   - The table is built from a list of columns (`ACCOUNT_COLS`), so the forecast column of the next task is one more entry.

7. **What differs from the mock-up.**
   - No forecast column, chip or settings (the next task).
   - The share bar gives way in a narrow window, as the trend column of the resources table does; the cost stays.
   - The existing "Resets in …" string of the popover is used in the limit cells rather than a new one.
