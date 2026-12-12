# T-0348: A Worker stays running while the turn its last subagent starts gets going

1. **When the last background subagent or shell settles on a running task, the Worker stays `running`; the stall watchdog decides whether that turn ever came** (follows 151, T-0046, T-0064).
   - Cause: Claude Code starts a turn by itself to hear the report, but the session counts as busy only from that turn's first message. A turn that thinks first can stay silent for minutes; on T-0344 it was 2 min 16 s. Meanwhile the background count dropped to 0, and `onBackground` set the Worker `idle`. The Dispatcher's list and the tray read that `idle`.
   - `isStalled` now accepts a `running` Worker whose session is not busy and has nothing left in the background. The stall clock and reminder are as before, so a turn that never comes is still reminded at 5 min and flagged as stalled after that.
   - A task that is no longer running still leaves the Worker idle when its background work settles.
   - The edge left open is the same as before: a turn that thinks for more than 5 min before its first message gets the stall reminder. The reminder is queued behind that turn, so it is noise, not harm.
   - Rejected: marking the session busy when the background count drops. If the turn had already run, nothing would clear it.
   - Rejected: turning on Claude Code's `session_state_changed` events (`CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS`). Whether they fire between turns while subagents run could not be checked here, and they would change how every session ends a turn.
2. **The Dispatcher's Worker list names the status the window draws: idle on a running task reads `running`, a flagged one `stalled`** (`statusWord` in `shared/workerState.ts`).
   - The window already drew such a Worker as running (`workerState`, `canStop`). Only the Dispatcher's `[idle]` could make it take a busy Worker for a free one.
