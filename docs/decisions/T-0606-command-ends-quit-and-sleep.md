# T-0606: When a command is over, and what a restart and the sleep wait for

1. **A command is over when its own process is; the rest of its output gets 2 seconds.**
   - "!" lines, scripts, run commands, setup commands and a preview's build steps share `whenEnded` in
     `src/main/procs.ts`. Before, a program left in the background held the output open, and the command with it.
   - That program is left alone: its output is still read, so it does not break, but not shown. The app no longer
     has a way to stop it, and it goes on after a quit, like one started in a terminal.
   - Rejected: ending it with the command, as it may have been started on purpose; waiting longer, as the chat hand-over
     and the queue behind it wait too.
2. **Stop during those 2 seconds ends the wait and keeps the command's own exit code.**
   - The command did end by itself, so "stopped" would be wrong.
   - A quit in those 2 seconds leaves it as it is: shown as stopped after the start, as a run cut off by a quit is.
     Handing over its result then would lose it with the Dispatcher that is closing.
3. **Stop and the setup's 20-minute limit end the process tree from the command's own process.**
   - `taskkill /T` follows parents that still run. A program whose parent has already ended is out of its reach; the
     command is over then anyway (1).
4. **Any "!" line, script or after-merge work under way holds a restart into an update and the sleep.**
   - Changes 0239, where only a line whose result goes to the Dispatcher held the sleep: a deploy script was cut off in
     the middle. The check of the named files before an after-merge script counts too, as the script follows it.
   - The update's button shows "Commands running {n}" with the other reasons, or it would be off with no reason given.
   - Lines typed in the side terminal still hold neither.
5. **A task that the user holds, or that is scheduled for later, does not hold the sleep.**
   - Follows T-0542, which already lets them out of a restart's reasons. Such a task may wait for days, and
     nothing runs for it until then.
6. **The Codex check runs `codex --version` through cmd.exe on Windows, and where.exe says whether it is there.**
   - The session starts Codex through the shell, so `codex.cmd` works there. cmd.exe has no exit code of its own for a
     missing program that can be told from a failing one, and "missing" gives the install advice, not `codex login`.
7. **Quitting ends the merge queue's tests and screen check, waits for that, and keeps no result.**
   - With no result the entry is to be tested again after the start, as T-0543 has it. A failure would take it out.
   - The stop is synchronous (`atQuit` of `runLine`, about 0.1 s, at most 5 s for each run): Windows ends the app's own children
     with it, and a `taskkill` started just before would go before it had stopped anything.
8. **On Windows and macOS a file that a command names in another case is looked up as git has it.**
   - The check for changes in the merged branch asked git for the name as written, got nothing, and took the file for
     unchanged. The lookup goes folder by folder, only when the exact name is not there.
   - An approval given before this with such a name does not match once and is asked for again.
   - Rejected: refusing names in another case, as the command itself runs.
