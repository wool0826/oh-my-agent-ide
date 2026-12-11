385. **A task pinned to a Worker that is still on another task waits for a slot when what it waited for ends, and starts when that task ends** (T-0322; T-0319 audit W-3).
    - `shared/slots.ts busyElsewhere`: another of the Worker's tasks is running or waiting. `settleBlocked` and `fillSlots` skip such a Worker. `waitForSlot` keeps its status line, which says what it does now.
    - Rejected: sending the new task into the turn under way, where its message would mix with the review or CI fix the Worker is doing.
