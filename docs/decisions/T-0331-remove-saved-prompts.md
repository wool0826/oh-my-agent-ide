# T-0331: Saved prompts removed

1. **Saved prompts are gone; "/" at the start of a chat line lists /compact, /new and the skills** (the user asked for the removal; changes 275 and 6A).
   - Removed: the right sidebar's Prompts item and its form, the `prompt:add` / `prompt:update` / `prompt:remove` channels, `prompts` in the state and the window's snapshot, the "Save current input" row, the prompt rows of the "/" list, and their strings and styles.
   - A Worker's composer has no "/" list any more: saved prompts were all it listed there.
   - Kept: the "/" list itself (now `shared/slash.ts`, `ui/slash.ts`) with the commands and the skills, and Up for the sent-prompt history.
   - Existing data: `prompts` in a state file is ignored, not deleted. It stays in the file, so nothing the user typed is lost and no migration or pre-migration copy is needed. Nothing else on disk held prompts.
   - Rejected: dropping `prompts` from the state on load (it would throw away the user's text for no gain); a state migration (a version bump and a backup copy for one unused key).
2. **The message preset holds the picked skills only** (follows T-0315).
   - Only a saved prompt could set a preset's repository, model or plan first, so those fields, their chips, the `[Preset for the tasks of this message …]` line and `applyPreset`'s repository/model/plan handling went with it. `shared/preset.ts` keeps the skills path as it was: chips over the composer, `picked_skills` on create_task and compare_task, the skills line to the Dispatcher.
   - A chat message sent earlier with a repository, model or plan-first chip still loads; those chips no longer show over it. Its skill chips still do.
   - Rejected: keeping the unused fields "for later". Nothing could set them, and each one was a branch to test in main and the window.
