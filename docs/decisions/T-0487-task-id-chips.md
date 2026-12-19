# T-0487: task ids as chips with a card

1. **A known task id in the app's text is a chip; its card says the title, state, Worker and repository.**
   - `shared/taskRefs` `linkTaskIds` finds `T-` and 4–6 digits in the drawn HTML's text, never in a tag, code, a code
     block, a link or a control, nor inside a path, a branch or a longer word. An id the app does not know stays text.
   - Where: rendered Markdown (Dispatcher and Worker messages, result summaries, plans), chat event lines, the user's
     messages, queue lines (sidebar, Worker list, Board, the waiting card), the "starts after" and overlap rows and the
     Today view, whose task links became chips.
   - The card reuses the tooltip's card (`data-tip-card`, the run card's parts), so hover and keyboard focus show it
     the way the running rows do. States: running, queued, blocked, held, PR in review, done, merged, failed,
     cancelled. "PR in review" was added: a task with an open PR is none of the others.
   - Inside a row that is a button itself (sidebar queue row, Worker list row, Board card, Today's running row) the chip
     takes no tab stop: a control inside a control is not allowed. Its hover card and press still work; the row stays
     the keyboard's stop.
   - The chip is accent-tinted, so it reads apart from a code span. Rejected: the neutral code look (an id and a
     `path` looked the same).
2. **A press goes to the task and flashes it.**
   - Waiting with no Worker: its own waiting card (T-0146). Running or waiting on a Worker: that Worker, with its
     waiting card or its task card flashed. Finished: its result card in the inbox, or its Worker when the card is gone
     (`gotoResult`).
   - Today's task links went to the Worker before; a finished task now goes to its result first, the same as every
     other chip.
3. **A status line gives the title after the id, once per line, cut with an ellipsis.**
   - Chip and title are one piece (`.tref-w`) that wraps as one and cuts the title to the room it has; resting on the
     cut title shows it in full (the app's tooltip).
   - On the waiting card the why line already names the task with its title (`taskRef`), so the starts line gives
     only the chip.
