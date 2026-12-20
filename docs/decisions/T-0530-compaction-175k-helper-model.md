# T-0530: Worker compaction at 175K, the helpers' model

1. **A Worker is compacted in the middle of its task once its context passes 175K** (`WORKER_COMPACT_AT`, changes T-0392 1, user's choice from the T-0527 token report).
   - The Worker window (`autoCompactWindow`) follows: 175K plus the 33K reserve, 208K. The Workers screen's context meter reads against 175K.
   - Unchanged: the 100K compaction before a new task, the 20K-growth rule, the compaction instructions and the task record given back after it.

2. **The small Claude Code helpers run on the settings' Claude model (Opus 5.5), as before; the account is picked for that model** (`helperPick` in `src/main/helperPick.ts`; user's choice, reverting the Sonnet/Haiku pick of PR #510).
   - Helpers: self-reviewer subagent, advisor, answer-for-you check, memory suggestion and tidy, export page, permission guess. `claudeHelperModel()` returns `claudeTaskModel()`: the Dispatcher's model, unless that is a ChatGPT model, then the Workers'.
   - Kept from #510: the account is chosen with that model, so one held by the model's own weekly limit is passed over.
   - Rejected: Sonnet 5.5 for the helpers and Haiku 5.5 for the permission guess (PR #510); the user wants them on Opus.
