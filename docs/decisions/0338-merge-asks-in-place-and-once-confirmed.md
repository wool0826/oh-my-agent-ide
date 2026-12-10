338. **Merge asks in place and, once confirmed, says where the merge is until it is done** (T-0256, brought back by T-0283, fixes 210's button).
   - The report: the button went "Merge" → "Merge it?" → "Merge". Two causes. The ask and the confirm redrew everything forced, which sends the
     Dispatcher and Worker threads back to their end: a reader scrolled up saw the thread jump, and the second click could land elsewhere and cancel
     the ask. And a confirmed merge showed a plain "Merge" again: for ~120 ms before the queue reached the window, then dimmed while queued.
   - Now the ask redraws unforced (the chat's draw key has the ask and the queue's phases), so the thread stays where the reader left it. A
     confirmed Merge shows the queue's phase (In line, Updating the branch, Waiting for checks, Merging) with a spinner, from the click until the PR
     is merged; if the queue refuses it at once, the button is back to what it waits for (`mergeGoing`, shared/mergeQueue.ts).
   - Rejected: disabling the button while queued without a label (the same "Merge" the user found confusing).
