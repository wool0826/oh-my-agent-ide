386. **Archiving a Worker drops the messages held for it, and a task paused for a usage limit on an archived Worker gets the worktree back before it goes on** (T-0322; T-0319 audit W-6, W-7).
    - The chat log says how many were dropped. The retry drops held messages it finds for an archived Worker (saved before this change). `archive` stops after looking at the worktree when the Worker was brought back meanwhile.
    - Rejected: keeping held messages through the archive, since a later retry would open a session with no folder under it.
