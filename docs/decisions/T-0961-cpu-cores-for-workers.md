# T-0961: CPU cores for the Workers and the merge queue

The user asked for a setting that the IDE enforces, half of the logical processors by default. These are the choices made on the way.

1. **On Windows every limited process is bound to the same processors (processor affinity), and what it starts gets them with it.**
   - One set of processors for all makes the number a total: two Workers and the queue share it, they do not get it each.
   - Claude Code, the Codex server, a repository's setup command for a new worktree and each command of the queue are bound as they start, by the PowerShell the resource
     monitor keeps running (T-0663). No native module.
   - Node.js reads the affinity, so `npm test`, the e2e run and ESLint choose fewer parts by themselves.
   - Rejected: a Job Object with a CPU rate (T-0663, 2: Node puts children in jobs of its own, and ours would end background
     processes with the app); `start /affinity` in front of the command (the SDK would hold and end `cmd`, not Claude Code).
2. **With each process table, all limited processes are looked at again.**
   - It catches what one started in the moment before it was bound, and gives running processes a changed setting. Right after a
     start or a change a table is taken at once; otherwise every 5 or 15 s.
   - `ProcTree` hands the limit on like the owner. A process that chose fewer processors itself keeps them.
3. **The last processors are used.** Windows gives its own work the first, so the app and the user's programs have those free.
4. **The Codex server is limited as a whole.** All Codex sessions run in it, so a Dispatcher on Codex is limited with the
   Workers. A Dispatcher on Claude is not.
5. **Tools are told the number too: cargo, Rust tests, rayon, OpenMP, CMake.**
   - Rust does not read the affinity, so it would start a thread for every processor.
   - A smaller number in the user's environment or in `.cargo/config.toml` (from the folder up, and the user's own) stays. It has
     to be read, as the variable goes before that file.
   - Rejected: Vitest's variable. It may go before a smaller number in the repository's own configuration, and the affinity holds anyway.
   - A session that is open keeps the variables it started with until its process starts again. Its processors change at once.
6. **macOS has the variables only.** It has no way to bind a process to processors. Nor has a PC with more than 64 logical
   processors, where one mask does not name them all.
7. **The queue's time limits grow as the processors go down: all / setting, four times at most.**
   - 20 minutes for a command and 15 for the e2e files were measured on all processors; half of them gives 40 and 30.
   - A hung check holds the queue that much longer, so the growth has an end.
   - The e2e runner looks at how busy its own processors are, not the whole PC, which would never look busy to it.
8. **Not limited:** the app, Claude sessions that are no Worker's, scripts and terminals the user runs, the preview of a branch, and the
   build of an update from source. Nor is what a Worker asks another program to start (a Windows service, WSL, Docker).
