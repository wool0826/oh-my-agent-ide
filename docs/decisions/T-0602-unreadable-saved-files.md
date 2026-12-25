# T-0602: Saved files that cannot be read, checkpoints that cannot be saved

1. **Only a file that is not there counts as a first run; any other read error is tried again, then stops the saving.**
   - The state and settings are tried for about 3.4 seconds at the start (`START_WAITS` in `src/shared/readRetry.ts`),
     long enough for a backup or virus scan to let go. Bookmarks and daily backups, read while the app runs, get
     about 0.4 seconds (`READ_WAITS`).
   - Rejected: trying until it works, which would leave the app without a window and without a reason.
2. **State that stays unreadable starts the app empty and read-only, and says so.**
   - Also when only `chat.jsonl` or `tasks-done.jsonl` is held: showing part of the state would look like a loss.
   - No restore from a backup: the file itself is good, only held. A restart once it is free brings all back.
   - The same for a daily backup that is held while it is needed: passing over it would save an older state, or fewer
     records, for good.
   - No task can be made in such a launch: task numbers would start again at T-0001 and share branches with old tasks.
   - Bot proposals' staged copies are not swept in such a launch (`botBuild.ts`): the cards that name them are unread.
3. **Settings that stay unreadable run on the last good copy for that launch, read-only.**
   - The copy names the right data folder. With no copy either, the existing read-only start on defaults applies.
4. **Bookmarks that cannot be read refuse the change instead of starting a new file.**
5. **A checkpoint that could not be saved is an error, no longer a silent "nothing to save", and stops going back.**
   - Before a Worker's turn it is still only logged, as before: telling the user there would be a new feature.
6. **On Windows, files with device names (`nul`, `con`, `com1`, … with any extension) are left out of a checkpoint and
   stay where they are on going back.**
   - Git for Windows cannot add them and fails the whole save. What is not saved must not be removed either.
   - Rejected: `git add --ignore-errors`, which would also hide a real file that could not be read.
7. **A Dispatcher turn releases the mark of every waiting shell run in memory, not of the last 200 chat items.**
   - This also frees states already stuck: at the next turn the chat behind the mark moves to `chat.jsonl`.
