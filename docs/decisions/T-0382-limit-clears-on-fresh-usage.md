# T-0382: A fresh usage reading with room ends a limit mark

1. **The real usage decides, not the stored limit mark: a fresh reading with room ends the mark at once.**
   - Before, a mark (`limitedUntil`) set by a rejection held until its own reset time, often days for the 7-day
     window. A reading that showed 0% after a reset ticket changed nothing, so the Dispatcher and Workers stayed idle.
   - "Room" (`hasRoom` in `shared/usage.ts`): at least one live window was read, and none is at 95% or more. 95% is
     the threshold `limitEnd` already uses for a (nearly) full window.
   - It applies to every fresh reading: the usage endpoint, the one-token probe, the ChatGPT account's limits from
     Codex, and the usage a session reports. A probe or Codex reading that says the limit was reached keeps it.
   - Rejected: clearing on any successful read, whatever it shows. A window still full would free the account only
     for the next session to be rejected again.
2. **Ending a mark tries the waiting work again at once, as switching an account back on does.**
   - The account emits `resumed`, which runs `retryAfterLimits`: queued Worker tasks, held messages, the
     Dispatcher's held turn and bot runs. Tasks pinned to that account go through the same queue.
   - Before, the only wake-ups were the mark's own end and the two-minute retry, and neither saw a mark that was
     no longer true.
3. **A reading that began within five minutes of a rejection does not end it.**
   - A session that reports a rejection can report its usage figures in the same breath, and they may lag behind
     the rejection. Clearing on them would free the account only for it to be rejected again.
   - The app notes when it set each mark (in memory). A mark from before the app started can end by the first
     reading.
   - Rejected: comparing the mark's value before and after the read. A new rejection with the same reset time looks
     unchanged, and the live paths (a session's figures, Codex's notifications) have no "before".
