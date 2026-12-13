# T-0352: The decision tray after the UI/UX review (T-0349, mock-up T-0350)

1. **In the Dispatcher's tray only one card is whole; every other card is its head in one line** (report M1; changes 312 for the tray).
   - The whole card is the selected one, or the first while none is selected. A folded card reads `kind · who · what it asks` (the command's first line, or the question) with an Open button; a click on it or ↑↓ selects it as before.
   - The fold is CSS on the cards the tray already draws, so selecting stays in place with no redraw and the keys are unchanged.
   - The tray's cards take at most `min(40vh, 360px)` (was `min(46vh, 420px)`), about half the thread; the height handle still makes it taller. The mock-up's `min(32vh, 300px)` cut a single permission card's buttons in an 800px window.
   - A Worker's tray is unchanged: its cards are all whole.
   - Rejected: a separate summary list above one card. It would draw every decision twice.
2. **Lines the small model guessed are behind the permission card's Details button** (report M1; follows 318).
   - `Reason` and `Expected result` rows marked as guessed, and the row that waits for the guess, show only when the card's details are open. The button is in the card's head and is there only when such a row exists.
   - What the Worker itself said is never hidden.
3. **"Needs your decision" is blue with the fork icon in the tray's head too; its title is in the text colour** (report H1, M6).
   - The head used `--warning` for its 12px title: 2.2:1 on the light theme. Orange is left to waiting and warnings.
   - The right rail's bell stays: it is the Inbox tab's icon, not a state.
4. **The slot clock reads `10 min`; its sentence is the tooltip. A question card's `What` row is left out when it only repeats the question or the task's title** (report M10; `repeatsLine` in `shared/brief.ts`).
5. **A bot proposal's Approve and Reject stay at the tray's foot while the card scrolls; so do a plan's and a permission's answers** (report H2, option A of the mock-up, chosen by the Dispatcher).
   - A plan card is as long as a bot's, and a lower tray would cut a permission's buttons, so every card with one row of answers gets the same foot. A question's options are a column that can be taller than the tray, so they scroll with the card.
   - Rejected (option B): folding the settings table to six rows. The answer would still move with the card's other parts.
6. **The open tray covers the gaps around it, so no thread text shows between it and the composer** (report L11).
