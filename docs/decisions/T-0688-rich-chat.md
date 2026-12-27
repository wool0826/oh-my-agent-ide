# T-0688: scopes in the hand-out card, live Worker buttons and two-column lists

1. **A scope line stays a stored message; the window finds which lines are scopes from the texts and does not draw them.**
   - The line is the one above the hand-out that says the task's scope, in any app language. When the scope was changed since, it is the scope line right before the hand-out. So old chats get the new look with nothing rewritten, and Telegram keeps its line (`src/shared/handScope.ts`).
   - A scope line that leads to no hand-out, also when its task failed or was cancelled before one, stays a bubble, so nothing said is lost.
   - Search, bookmarks and quotes of a hidden line go to the card and open that row.
   - Rejected: a mark on new messages, which would leave old chats as they were.
2. **Which scopes are open is kept while the window is open, not stored.**
   - Every scope starts folded, as in the mock-up. A row without a scope has no button.
3. **The user's answer to a decision ends a hand-out card, as a message of theirs does.**
   - Tasks handed out after it start a new card at that place.
   - An answer the app gave for the user (away, or at the deadline) counts too: the tasks after it follow from it just the same.
4. **A Worker in an answer is bound to one task, by the first of these that gives one.**
   - The task the text names; the last one handed out before the answer in its turn; the one whose report it answers; the first one handed out after it in its turn; the one the Worker was on at that time.
   - A turn here ends at the user's next word or the next report, so the answer "W-01 finished" keeps its task when W-01 gets the next one right after.
   - None of these: the button has the idle look and still opens the Worker. A later task is never taken for it. A Worker the app does not know stays text.
   - Rejected: storing the task with the message, which old chats do not have.
5. **The message's markup holds no state; the states are written on the buttons that are there.**
   - A progress step changes attributes of the buttons that differ and the card of that task (`paintWorkerRefs`, `redrawHandouts`), so the messages are not made again and the scroll position stays.
   - The step is drawn from an attribute, and the button is inline text rather than a flex box, so a copy has the id alone and no added line break.
6. **A list has two columns when at least two items, and all of its items, start with a bold title of at most 40 characters.**
   - One item is no table, and a longer bold start is a sentence. Nested lists and mixed ones keep today's look.
   - The layout is CSS over the same list: the title floats in the item's padding, and the mark between title and text is out of sight but still copied. A grid would add line breaks to a copy.
   - It needs a thread of 520px; below that the plain list shows. The thread is measured, not the window, as the side panels change its width.
