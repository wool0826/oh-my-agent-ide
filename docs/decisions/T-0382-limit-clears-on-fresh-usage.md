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
3. **A reading that began before a new rejection does not end that rejection.**
   - The refresh notes the mark when the read starts and clears only if it is unchanged, so a session's rejection
     that arrives during the request stays.
4. **`e2e:limit` takes an optional account id** so a flow can hold one account while another is free.
