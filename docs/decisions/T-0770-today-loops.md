# T-0770: Loop work in its own section of the Today view

The user chose option A of the mock-up T-0769: a card a loop above the topic cards. The choices below were not the user's.

1. **A loop is a topic of the day's digest, with a key of its own.**
   - `dayWork` (`src/shared/todayLoops.ts`) puts each task in one place, so the totals, signatures, summaries and corrections reuse `shared/today.ts`.
   - Rejected: a second digest for loops, which would count and summarise by its own copy of the rules.
   - A task whose loop is no longer kept counts as the user's own.
2. **An earlier day keeps the summary written of both.**
   - The topic shows its old text though its loop tasks moved to the loop's card; a loop that was the whole topic takes that text.
   - A loop of an earlier day keeps the summary it has, also when a task changed after midnight, and shows none when it had none, until the user presses "Summarize again": no model call for its past days by itself.
   - The user's own topics of earlier days are written again as before this change.
3. **Spend by day is kept from now on; before that, only what is known shows.**
   - New: `LoopRound.turnUsd` (the Dispatcher's turns by day) and `Task.spendDays` (loop tasks only). Both hold one number a day.
   - An older task's whole cost stands on the first day it counts for. The Dispatcher's older turns are in the loop's total only, so the days may add up to less than the total. An unknown amount is "–" beside the total, and nothing in a round.
4. **A task picked after the loop was over is linked by `Task.loopPick`, not by `Task.loop`.**
   - `Task.loop` would bring it into the loop's limits and spend. The link only places it in its round here; its cost is not the loop's.
   - Follow-ups of such a task keep the link. Tasks picked before this change have none and stay in their topic.
5. **What a round rejected or skipped is on the day the round ended.**
   - The notes have no time of their own; on every day of the round they would count twice.
6. **A task in progress is counted on the card and listed in Running only.**
7. **A card that waits for the user is a row of its round and opens the decision.**
   - A small addition to the mock-up. A loop that is over does not come back on later days for it.
8. **A card opened stays open on other days.**
   - A round of another day leads there with the same card open.
