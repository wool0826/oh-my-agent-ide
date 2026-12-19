# T-0496: Worker sessions ended from outside come back by themselves

1. **A session whose process was ended from outside is a crash leftover, not a task error.**
   - `shared/crashRecovery` `endedFromOutside`: exit code 0xC000013A (3221225786, Windows ending console processes with
     their console, the session or the computer), 0x40010004, 128 + SIGHUP/INT/KILL/TERM, or "terminated by signal".
   - Why: on 12-18 the Dispatcher and six Workers ended at once with 3221225786; four idle Workers stayed in `error`
     through the next start, and an older version failed any task under way.
   - Rejected: telling them apart by the app's crash marker (the 12-18 run quit cleanly after its sessions died, so it
     left none); exit code 1 (also a real failure).
2. **Ended from outside: no task under way, the Worker is idle with its session id; mid-task, it resumes once.**
   - While the app stays up, the sessions are opened again 20s later (`CRASH_SETTLE_MS`: an app going down is gone by
     then) on their session ids and told to go on; the Dispatcher gets one line. If the app went down too, the state
     says running and the next start resumes it as any interrupted task.
   - A second end in a row, before a turn of the resumed session ended without an error, stops the task as
     interrupted (`task.crashes`); the existing continue button on a failed task resumes it with one click.
   - Rejected: resuming without a limit (a session that keeps dying would loop).
3. **The resume message asks the Worker to check what is already done before going on.**
   - git status and log, a pushed branch, an open or merged PR: a crash during a commit, a push or a merge is not
     done twice. Shared with the normal restart message (`RESUME_MSG`).
4. **Messages held for a compaction the dead process took with it go to the new process.**
   - The session gives them back with its error; they are sent instead of the resume (a task message held for the
     compaction before the task is where the work stood). Before, they stayed held for ever.
5. **At start, Workers saved in `error` by an ended session are repaired; the Dispatcher hears what came back once.**
   - Idle again with their session id, their history kept; a task still under way resumes. A real error still fails
     its task as before. One `After the app restart: …` line lists the resumed, repaired and interrupted work.
   - The four Workers left so on 12-18 (W-02, W-22, W-38, W-39) were already archived or reused by the time of this
     change (no Worker is in `error` in the store), so nothing in the store was edited by hand.
