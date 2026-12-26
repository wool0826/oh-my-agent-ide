# T-0663: The resource monitor counts everything its Workers start

1. **A process is known by its pid and its start time, and stays its owner's after its parent ended (changes T-0390, 2 and 3).**
   - `shared/procTree.ts` remembers each process seen under the app, a session or Codex. Git Bash, `timeout`, `npm` and
     background jobs end the process in the middle; what is below stays with the Worker that started it.
   - A pid used again has another start time, so the new program is not counted, nor is what it starts.
   - An orphan whose parent was never seen goes by what it shares with the others: its console's host on Windows, its
     process group on macOS and Linux. One shared with the app itself says nothing (that is of whoever started the app).
   - Rejected: a Job Object per session (see 2); matching by command line (fragile, T-0390).
2. **No Job Object, tried on Windows 11 with Git Bash and Node.**
   - Its accounting works and Git Bash's processes stay in it. But Node puts each child in a job of its own that kills
     what is in it when the app ends, and lets grandchildren out of it silently. With a job of ours on the session they
     no longer get out: a background process that survives an app restart today was ended with the app.
3. **On Windows a few lines of C# in the PowerShell the monitor already keeps running look at the process list.**
   - Every 15 ms while processes start, else every 100 ms (250 ms on a Windows before 11 24H2, which has only the slower
     list). A handle on each new process gives its whole CPU time after it ended, so short ones count.
   - The list is Windows' own (`NtQuerySystemInformation`), which Task Manager and Process Explorer read too. It reads
     only: no admin rights, no native module, nothing is changed in any process.
   - Cost on a 16-core PC: 1.1 to 1.3 % of one core, up to 3.4 % with the PC at 100 %. The query it replaces took 1.3 %
     in PowerShell and 2.1 % in Windows' WMI service.
   - Where `Add-Type` is forbidden the old query goes on, with the start time: then only 1 holds.
   - Rejected: a native Node module (a build per platform and Electron version); process events from WMI or ETW (admin
     rights).
4. **On macOS and Linux `ps` is taken every 2 s between readings.**
   - It has no way to tell of a process that ended: its option for ended children (`-S`) is compiled out in Apple's
     source. What starts and ends within 2 s is not counted there.
   - Checked with unit tests on `ps` lines only, not on a Mac.
5. **Processes are followed while the window is hidden too; readings still are not taken then (changes T-0390, 4).**
   Otherwise what a Worker started in that time would have no owner after its parent ended.
6. **Programs opened for the user are not counted.**
   - An editor or terminal opened from the app and the preview copy of the app are marked when they start.
   - A browser or viewer Windows opens for a link or file is known by having no console after 2 s: all of the app's own
     tools have one. It counts under the IDE for those 2 s.
   - Rejected: marking each `shell.openExternal` call (Electron does not tell the pid).
7. **A process that ended adds its CPU time to its row, not its memory, and is not in the process count.**
