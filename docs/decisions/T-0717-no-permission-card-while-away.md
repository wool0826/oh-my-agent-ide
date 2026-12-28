# T-0717: No permission card that the user switched off, and none while Away

The user asked for two things: a switch for the "Auto mode unsure" card, and that the Dispatcher settles every
permission by itself while Away is on. The choices below are how that was done.

1. **The switch covers only the card that says "Auto mode unsure".**
   - A rule that is still on, a path outside the Worker's folders and Claude Code's own reason still ask.
   - Why: the switch and the card read one function (`askCause`), so what the switch takes away is what the card names.
   - Rejected: letting every call through, as `all` does on an Ollama account (T-0403); it would take away cards with a
     stated reason.
2. **Whoever has every always-ask rule off starts with this one off too.**
   - Asked for by the user. It is read from the stored file (`askUnsureFrom`), and only while the file has no choice of
     its own.
3. **It reuses the pass check of the Ollama accounts and the record of "Allow for this task".**
   - `permitPasses` keeps questions, plan reviews and always-ask rules out. The task's permission record has each call.
   - It applies in auto mode only: in plan mode auto mode was not what asked.
   - While Away is on, Away's rules decide instead.
4. **While Away is on a permission is allowed, judged or refused; it never waits.** (changes T-0316, 361)
   - Allowed at once: what stays in the worktree, the Worker's workspace or the temp folder, where its scratchpad is.
     Not the app's own `oma-*` folders in the temp folder (the merge queue runs its tests there) nor another session's
     scratchpad: those are judged.
   - Judged: everything else. A judge that fails or has no account left counts as a refusal.
   - Refused at once: the locked kinds, a merge that is not the task's own or not green, a bot builder's dry run.
   - Plans, questions and Dispatcher cards are as before.
5. **An always-ask rule left on "wait" in the Away popover now refuses, and its button says Deny.**
   - Why: a card may not wait, and handing it to the judge would loosen what the user chose to keep.
   - "This line could not be read" goes to the judge, since it says nothing about what the line does.
   - Rejected: turning the stored value `wait` into another word; old settings files keep working.
6. **A line that hides a locked action is refused before the judge sees it.**
   - Scripts named for a deploy or a release, a locked command inside inline code or a here-document fed to a program, a
     delete after a `cd` out of the worktree or of a place the line does not say (`rm -rf "$1"`), a push option in a
     variable, and a connector's tool that releases, deletes or merges by its name.
   - A locked always-ask rule holds here also when it is switched off, and neither "Allow for this task" nor an Ollama
     account's choice passes over any of these while Away is on.
   - Why: these used to wait for the user as "code" or "outside"; the judge must not be the one to allow them.
   - It is checked only for a call that is asked about, so it makes no new call ask.
   - A delete in the workspace or the temp folder stays a delete outside the worktree, which is locked.
7. **`set -e` is no longer read as printing the environment.** (corrects T-0318)
   - Only `set` alone prints it. The user's own example starts with `set -e` and would have been refused as a secret.
8. **A refused Worker is told whether to look for another way.**
   - Only the user can allow it: do not try it another way, go on, name it in the report. Denied by the Dispatcher: find
     another way.
   - A refused delete also says to write paths inside the worktree out in the line, since a place in a variable or a
     pipe is refused without being known to be outside.
   - The return summary lists the first kind before the rest.
9. **A no given while Away is on is not a no of the user.**
   - The permission record marks it, and the lessons (memory suggestions) leave it out.
