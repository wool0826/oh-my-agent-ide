# T-0881: Dispatcher tools for what only the window could change

1. **Eleven tools, one per thing the user names, each with its actions inside.**
   - `repo_settings`, `app_settings`, `saved_scripts`, `memos`, `bots`, `set_account`, `update_automation`, `rerun_task`,
     `merge_queue`, `archive_worker`, `pick_attempt`. Tool descriptions are read every turn, so listing, changing and
     removing share one tool.
   - `start_task` now also starts a task held by the usage forecast, on the user's word. It refused that before.
   - `list_repos` keeps its output; `repo_settings` without changes lists the values.
2. **Harmless values change at once; commands to keep, removals and guarded settings wait for the user's press.**
   - Commands are run later without another question (`setup` in each new worktree), so the card shows them exactly as
     they would be stored. Follows `run_script` (T-0486) and `update_app` (T-0519).
   - Such a card (`Decision.change`) is never answered by Away, a deadline, `close_decision`, `update_decision`, a reply
     in the chat or a notification's button. On the phone its button comes only under the whole command.
   - It does nothing when what it replaces changed after it was posted, or when words came with the press (T-0682).
   - One card holds all commands of a call: all of them or none.
   - It is the usual question card, but its details start open and keep their line breaks: folded, Save could be pressed
     without the command being seen. The `run_script` card is left as it was, with its command behind the chevron.
3. **A turn the user did not start needs their quoted words, as for loops (`wordRefusal`).**
4. **A command that seems to hold a secret, characters that do not show, or long gaps is refused.**
   - The card goes to the phone and the command to the Dispatcher's conversation. The user writes such a command in the
     window. Old commands are shown with their secrets hidden.
5. **Every setting has its line in `settingsAccess.ts`: `now`, `card` or `window`.**
   - A new setting without one fails the type check, so none opens to the Dispatcher by accident.
   - On a card: budgets, self-review, update check and source, and the three shell settings.
   - Models, effort and the number of Workers are `now`, though they can raise the usage: the Dispatcher picks the model
     and effort of each task already.
   - A wrong value is refused. The settings' own clean-up would put the default in its place without a word.
6. **Left to the user, with no tool.**
   - Away, its hours and rules, always-ask rules, a task's allowances, a bot's tools: they widen what agents may do.
   - Answering decision cards, and the script after a merge, which is started by hand on purpose.
   - Adding, removing and signing in accounts, Jira, Telegram and bot secrets, what Telegram may do.
   - Memory remote, GitHub host, Jira address: data or a token could go to another server.
   - Connectors, Claude Code rules and memory: what agents are given.
   - Removing a bot or going back to an older version, restoring a checkpoint: hard to undo, decided by looking.
   - Files, downloads, previews and window layout: they need the window.
7. **`update_automation` is not for a turn from the phone, as `create_automation`.**
8. **Memos the user does not share are not told, and none is found by its id.**
9. **IPC and tools call the same functions.**
   - What was inside the IPC handlers moved to `settingsSave.ts`, `repoRemove.ts`, `memos.ts`, `rerun.ts`, `compare.ts`,
     `workerArchive.ts` and `shared/repoEdit.ts`.
10. **Fake agents can call any board tool: `@fake board <tool> {json}`.** For the e2e flows; only with fake agents.
