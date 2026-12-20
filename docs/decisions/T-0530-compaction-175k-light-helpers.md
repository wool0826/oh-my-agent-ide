# T-0530: Worker compaction at 175K, helpers on a lighter model

1. **A Worker is compacted in the middle of its task once its context passes 175K** (`WORKER_COMPACT_AT`, changes T-0392 1, user's choice from the T-0527 token report).
   - The Worker window (`autoCompactWindow`) follows: 175K plus the 33K reserve, 208K. The Workers screen's context meter reads against 175K.
   - Unchanged: the 100K compaction before a new task, the 20K-growth rule, the compaction instructions and the task record given back after it.

2. **The small Claude Code helpers run on Sonnet 5.5, the permission guess on Haiku 5.5** (`pickHelperModel` in `src/shared/helperModel.ts`, `claudeHelperModel(job)` in `src/main/models.ts`).
   - Before, `claudeHelperModel()` returned the Dispatcher's model (Opus 5.5) although it was meant to be lighter. Helpers: self-reviewer subagent, advisor, answer-for-you check, memory suggestion and tidy, export page, permission guess.
   - Haiku only for the permission guess: two short phrases from the given call. The answer-for-you check, reviews and memory edits are judgements, so Sonnet.
   - Fallback: when the accounts' model list lacks that id, the newest model of the same family they list (the permission guess then takes the Sonnet pick), else the Claude model from the settings (Dispatcher's, then the Workers'). With no list read yet the id is used as it is.
   - The account is picked for that model (`helperPick`), so one held by the lighter model's own weekly limit is passed over; with none left the helper runs on the settings' Claude model as before.
   - A bot's task that must run on Claude (plan first, MCP servers, report only) is real work: it keeps the settings' Claude model (`claudeTaskModel()`, the old rule).
   - No setting for it: there was none to keep, and the task adds no screen elements.
