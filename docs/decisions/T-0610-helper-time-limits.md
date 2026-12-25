# T-0610: Time limits of the remaining helper calls (bug 29 of the T-0595 audit)

1. **The judgment while away and the "Remember this?" check get 60 seconds, a memory tidy 5 minutes.**
   - Follows T-0604, where a question card waits 20 seconds because the user waits for it. Nobody watches the first two,
     so a slow answer is better than none. A tidy writes a whole file again, so it takes longer.
   - The limits are estimates, not measured: `src/shared/timeLimit.ts` holds them.
   - Past the limit the helper's process ends and the call counts as failed: the card waits for the user and nothing is
     approved, no "Remember this?" card appears, and the memory file stays as it is.
   - Rejected: one limit for all. It would cut off a long tidy or hold a Worker's card for minutes.
