# T-0687: the loop's card, its rail icon and its start card

The user decided (T-0679): option B, the left sidebar; limits are set each time; rounds go on past picks that wait. These
are the choices made on the way. Follows T-0686.

1. **The start card is a decision only the user can answer.**
   - `start_loop` posts it (`loopStart` on the decision) and starts nothing. The Dispatcher, Away, a notification's buttons and the phone cannot answer it; it takes no deadline and is not remembered.
   - It is the one decision card with its own fields, not a second kind of card or a dialog.
   - Rejected: starting at once when the chat already named a limit. The card is then filled in, and the user still presses Start.
   - It has the field for the user's own words like any question. Start or Cancel sent with words does neither in the app: the Dispatcher reads them and asks again (follows T-0682, rule 5).
2. **Asked for again, the open start card changes.**
   - One card per repository. Limits named now go over the ones on it; the rest stay, the user's own edits too.
   - A card cannot be moved to a repository that has one open; the app says so.
3. **Start stays pressable when it is blocked, and says why.**
   - It looks disabled (`aria-disabled`) and a press shows the reason: no limit, a time that cannot be read or has passed, a loop already in that repository. The app checks the same rule again (`startCardBlock`).
   - Rejected: a line of help on the card.
4. **The end is typed as a time.**
   - The mock-up had a stepper of hours. The app reads times like `18:00` everywhere else, and the loop's card shows the same time.
5. **The tasks of a round under way are on the loop's card only.**
   - Running, PR and Failed leave them out, and their counts too, so nothing is listed twice. A queued one also stays in the queue, where its order is.
   - Once the loop is over its tasks are in their usual sections again.
6. **What waits for the user is a chip beside the round, and the round goes on.**
   - It counts the loop's open cards, a problem's question last; pressing it goes to the first.
7. **Stop always opens its menu.**
   - "After this round" and "Now". After the first, only "Now" is left and Resume takes the stop back.
8. **The round is counted against a limit of rounds only, the bar against one of spend only.**
   - A loop limited by time shows its end. Rejected: a bar for each limit.
9. **On the rail: the round of the one loop, or the number of loops when there are several.**
   - Its colour is that of the loop that needs the user most.
10. **A loop that is over keeps its card until it is put away or its repository starts another.**
    - "Again" opens a start card with the same steps and no limits, or goes to the one open for that repository, unchanged.
11. **A decision card names the loop and the round it came from**, not only the loop, since cards of earlier rounds wait on.
