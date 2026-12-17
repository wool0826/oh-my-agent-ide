# T-0416: No idle Workers in the left sidebar; Running stays complete

1. **The left panel lists no idle or finished Workers: the Workers section of T-0413 is removed (reverts #440).**
   - The user does not want them there; the Worker list holds every Worker. Empty sections stay hidden (T-0388).
2. **An answer to a Worker's request puts its task waiting on the Dispatcher back to running even while its session is busy (`shared/taskStatus.ts` `answerResumes`).**
   - Why: a turn a background shell or subagent started could end without a result while the task stayed `waiting` with no request left, so the Worker was on an open task but off the sidebar's Running.
   - A task waiting on the user's decision (`waitingOn` null) still goes back only between turns; the decision puts it back itself (`permissions.ts` `decided`).
   - Rejected: listing idle Workers with a `waiting` task under Running in `canStop`, which would show the row but leave the task stuck.
