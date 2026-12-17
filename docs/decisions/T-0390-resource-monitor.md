# T-0390: Resource monitor (top bar chip + popover, Monitor view)

1. **One collector in main, one channel, one set of renderers.**
   - `main/resources.ts` takes one reading per tick: `os.cpus()` for the computer's CPU, `process.getSystemMemoryInfo()`
     for its memory (free counts cache as free, as Task Manager and Activity Monitor do), `fs.statfs` on the IDE home
     for the drive (every 60 s), and the OS process table once (Windows: `Win32_Process` from one PowerShell kept
     running, about 40 ms warm; macOS/Linux: `ps`).
   - Readings go to the window on `res-sample`, not in the app state, so no other panel is drawn again (T-0381). The
     window gets the kept ring (`res:history`) once and each new reading after it.
   - The chip, the popover and the Monitor view share `ui/resources.ts`: each value is marked `data-r="<key>"` and a
     reading only writes those values. Markup is redrawn only when the list of groups, the range, the metric or an
     opened group changes, and then through `patchInto` (T-0395), so what stays keeps its element and focus.
   - Rejected: two separate implementations for the popover and the view; putting readings in the app state.
2. **CPU % is of the whole computer (every core is 100%), as Task Manager shows it.** A group's CPU is its processes'
   CPU time growth over the time passed on every core.
   - A process not in the last table started since, and all its CPU time counts once. After a failed table read the
     next reading starts again (0%), so no growth is spread wrong over a longer gap.
   - A group's memory sums its processes' working sets (resident sizes); pages they share count more than once. On
     Linux the computer's memory in use counts the page cache (Linux is not a target platform).
3. **Groups: the IDE and everything it starts that is no one else's, the Dispatcher, Codex, and each Worker.**
   - Claude Code sessions are started through the SDK's `spawnClaudeCodeProcess` (`agents/spawnTracked.ts`, the same
     spawn options as the SDK's own), so the monitor knows each session's process by its label. Its error output still
     goes to the log; the SDK's exit errors lose the stderr tail they used to quote (the app does not read it).
   - Codex runs one server for every Codex session: it is one group, not split by Worker.
   - Short helper sessions (advisor, Away judge, memory suggestions) count under the IDE.
   - Processes whose parent ended first (detached background shells) cannot be traced and are not counted.
   - Rejected: matching processes to sessions by start time or command line (fragile); per-process GPU, network and
     disk I/O (no API in Electron or Node without native modules or admin rights).
4. **Readings every 5 s while the popover or the Monitor shows them, every 15 s while only the chip does, none while
   the window is hidden or minimised.** An hour is kept (`KEEP_MS`).
5. **The chip takes the warning tone at 90% CPU or memory of the computer.**
6. **The Monitor is a view without a tab: the chip's popover button, the command palette and Ctrl/Cmd+7 open it.**
   - No right sidebar, as on the board; the left sidebar stays.
   - Cards: CPU, memory, drive, processes. A stacked chart of the groups (CPU with the computer's line over it, on an
     axis of 10/25/50/100%; or memory, in whole GB), 5 min or 1 hour. A table of the groups; a group opens to its
     processes by name; a Worker's row opens it. A Worker's row in the popover opens that Worker too.
   - Why no tab: with the chip, a seventh tab did not fit even as icons at 960 px (T-0396's fitting test); the chip
     is the Monitor's way in, always on the strip.
   - Rejected: a Stop button in the table (stopping a Worker stays where it is today); the mock-up's interval chip in
     the popover foot (the interval follows what is shown).
7. **The chip gives way first when the strip is short (follows T-0396).**
   - CSS only: `flex-shrink` far above the view tabs', `min-width: 0`, the content aligned right and clipped, so the
     trend is cut from the left while the figure stays, and the tabs keep their names (or icons) in sight.
   - Rejected: measuring in `viewTips` and hiding the chip (`.squeezed`): on CI's Windows runners it stayed hidden
     after the window grew again, and it hid the whole chip where a narrower one fits.
8. **Fake agents read fixed values (`fakeSample`), the same on every run, so the screens' pictures hold still.**
   `e2e:resNext` takes the next one; `e2e:resReal` takes one real reading of the computer.
