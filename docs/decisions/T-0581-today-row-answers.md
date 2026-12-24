# T-0581: answering from Today's rows, and the Files list's kept days

1. **A Today row whose task has a card waiting gets one answer button, which unfolds the inbox's card under the row (changes T-0549 point 7).**
   - T-0549 point 7 left card buttons out as not asked for; the user has now asked (option B of the T-0577 mock-up).
   - The card is `decisionHtml(d, 'today')` with the inbox's own actions (`answer`, `answer-custom`, `dec-pick`,
     `dec-part`, `dec-send`, `dec-fold`, `plan-toggle`): no copy of the card or of its rules.
   - Rejected: buttons of the options on the row itself (option A) and a popover (option C), as the user chose B.

2. **The button is on the rows of the Running list and on a card's rows, wherever the task has a card (differs from the mock-up).**
   - The mock-up drew waiting tasks as rows of the topic cards. Since T-0549 point 2 a task in progress is drawn only
     in the Running list, so that is where most waiting rows are; a finished task with a card (a CI question on an
     open PR) is a row of a topic card. Both get the button, and the card unfolds under either.
   - Rejected: moving waiting tasks back into the topic cards, which would undo T-0549 point 2.

3. **A Dispatcher's card that picks from a mock-up is on the mock-up task's row; a Dispatcher's card with no task has no row.**
   - Only the Dispatcher asks several questions in one card, and its cards carry no task of their own. The one link a
     card has to a task is `mockupTask` (T-0520), so the pick is answered from the mock-up's row.
   - A card with no task and no mock-up stays in the inbox only: a row for it would be a new kind of Today row, which
     the task left as it is.

4. **A row with a card waiting is in the ask state, and the tiles and card counts count it so.**
   - A finished or merged task whose card waits was drawn as done; with the button on it, its icon and count say that
     it waits.

5. **After the answer the card folds, the row takes its next state, and the answer stays as a chip for the day.**
   - The chip is the row's last answer: a button's name for a permission, a plan or a bot ("Allow once"), the
     answer's words otherwise, each answer of a several-question card joined by " · ", cut at 32 characters with the
     whole answer in its tooltip.
   - It goes when another card waits on the row, on another day's page, and once the task has ended (its result is
     the row then). A mock-up's pick stays on its row for the day, as it is answered after the mock-up is done.
   - Rejected: keeping every answer of the day on the row, which grows without end on a task that asks often.

6. **The same card open in two places is one card: the first answer wins and both close.**
   - A row folds as soon as its task has no card left, whoever answered (the row, the inbox, another window, the
     phone). What is folded inside a card (details, the whole command, the reply field) is the state the inbox already
     keeps per card, so it is the same in both places.
   - Typed text is not shared: each place has its own field, and text typed under the row is dropped when the card is
     answered elsewhere, as the inbox's is.
   - Rejected: locking the card in one place while it is open in the other; nothing is lost by two views of one card.

7. **An update of the board leaves an unfolded card as it is.**
   - Today is drawn by the keyed patch, so the card's elements, typed text and focus stay. Which rows are unfolded is
     kept by task for as long as the view lives, and is not stored across restarts.
   - When the card goes while the focus is in it, the focus moves to its row (the button if it is still there),
     never to the page. When only the focused button goes and the card stays (the last pick of several questions),
     the focus goes to the card's send button.

8. **Unfolding does not move the focus.**
   - The button keeps it and says `aria-expanded` and `aria-controls`; Tab goes into the card, which is the next
     element. Rejected: moving the focus into the card, which would answer on a second Enter by accident.

9. **The card under a row is at most twice the inbox's width.**
   - Under a full-width Running row the card's buttons would span the window. Twice the right sidebar's width
     (`--inspector-w`) keeps it readable with no new token.

10. **The Files list keeps only the days the user pressed, in `oma.fileDays`.**
    - A JSON object of day to open or folded in the window's storage, next to the layout keys. It is not one of
      `LAYOUT_KEYS`: those are short values that the screen report cuts to 20 characters.
    - A day open by the rule (today, yesterday) is not stored, so it folds by itself once it is older. Today, when the
      user pressed it, is kept as they left it.
    - Days no longer in the list are dropped at each press, compared with the list without a search, and only once
      every file's creation time is read: before that a file is at its task's day, and a kept day could be dropped by
      that guess. A press during a
      search is of the search and is not stored. A value that is missing, broken or of another shape gives no kept
      days, and an entry that is not a day and a yes/no is skipped.
