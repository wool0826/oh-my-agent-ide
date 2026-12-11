384. **Writes of a whole file retry a rename that a Windows scanner holds up, and a failed write in a timer is logged, not thrown** (T-0322; T-0319 audit S-1).
    - `shared/atomicWrite.ts`: EPERM, EBUSY and EACCES get four short waits (15 to 250 ms) before the error stands. The temp file is then removed.
    - The state's debounced save logs and tries again two seconds later. The account pause timer and the quit handler guard each write, so one held file does not crash the app (crash.ts would relaunch it) or skip the other write.
