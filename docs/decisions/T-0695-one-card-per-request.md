# T-0695: One card per request in the chat

The user picked option B of the mock-up T-0690: one card per request that goes down with news, instead of a hand-out card and
a line for each merge, start and conflict. Follows T-0694 (names, states, what got better), T-0688 and T-0689.

1. **A task keeps its request when it is made.**
   - A user's message is a request. A reply to a report, or to an earlier message of the user's, goes on with that one.
   - The answer to a decision card belongs to the request the card was asked in, however it was given (pressed, in words, by
     the away judge, at a deadline); the card is then named by the question. A mock-up, a rerun and a follow-up join the task
     they come from.
   - One firing of an automation or a bot, and one round of a loop, is a request of its own.
   - Rejected: working it out from the chat each time. Lines between a question and its answer make that a guess.
2. **A task that fits none joins the task it waits for, else it gets a card of its own.**
   - So a wrong guess never puts a task under somebody else's request.
   - A revert by the button is on its own too: the user asks for it apart from the first request.
3. **An older task gets its request from the chat above its hand-out.**
   - The user's last message counts, over the answers in between. Nothing in the saved file is rewritten.
   - A task whose hand-out is not loaded keeps the lines of T-0694.
4. **Where a card stands comes from the chat and the tasks alone.**
   - A restart draws it in the same place, with nothing more to save.
5. **It goes down for news, once in 60 seconds; a start or a step leaves it.**
   - News: finished, failed, merged, closed, stopped at the merge, or waiting for the user. A task with something to merge is
     finished once that is merged. The 60 seconds are those of the chat's bursts (`BURST_MS`).
   - A hand-out after another word of the user's takes it down too, or the new task would show above the message that asked.
   - A merge that stopped on a conflict or a failed check counts after 15 seconds only: most are handed to their Worker by then.
6. **It stays while the user is at it.**
   - That is: reading further up, a key in the last 8 seconds, text selected in the chat, the finished card opened by a press,
     a scope open in it, or the keyboard in it. Its rows and count go on. It goes down within a second of that ending.
7. **A mark stays where the tasks were handed out.**
   - Name and time, and a press goes to the card. Only when something is drawn between the two.
8. **A request with one task has no header.**
   - One row with its time says it all; a header would repeat the name.
9. **An answer is drawn in the card its tasks are in.**
   - Unless it came with a note, belongs to a Worker's question, or the app gave it for the user (away, a deadline): that
     line says who answered. What the user said no to shows as "안 함".
   - The line that the tasks waiting for a cancelled one were cancelled too stays a line: they may be of another request.
10. **A task run again gives way to its second run.**
    - The rule of a loop's round (`roundTasks`); else a card with a failure mended by a rerun would stay red. A copy on a new
      Worker is a task beside the first, so both rows stay.
11. **A failure or a stopped merge says why, and who has it next.**
    - Handed to its Worker: the row says what is being mended. Nobody on it: a red "needs a look" and the reason. A press on
      the row opens the Worker; a failed task also has the button that goes on with it.
