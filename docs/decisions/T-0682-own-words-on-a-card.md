# T-0682: The user's own words on every question of a decision card

1. **The field is always open on a question; the button that unfolded it is gone there.**
   - It is the reply field cards had (T-0237, T-0629), under the options, on a card with one question and on each step of
     a card with several. A permission, a plan and a bot's card keep their button: what is written there is a refusal or a
     change, not an opinion beside an option. The summary's note keeps its button too, and opens by itself when it has text.
   - Rejected: a second field, or one unfolded per option.
2. **With the field untouched an option answers at once; with the field in use it is only marked.**
   - In use: it has words, or the user was in it when they pressed the option. The mark is a ring, the focus goes to the
     field, and Enter or the arrow sends both (or goes on to the next question). Pressing the marked option takes it off.
   - Someone who only presses buttons notices no difference: no extra step, the same keys.
   - Rejected: always marking first (a second press for every answer) and a timed "undo" after the press (the answer may
     already be acted on).
   - In a Worker's panel the composer is the field, as before (T-0254).
3. **Words and marks are drafts kept with the decision in the main process.**
   - They are saved 0.4 s after a key and before every move, so a view change, a fold, an update of the card and a restart
     keep them. They are never in the card's html, so typing draws nothing again and an open Korean syllable is not cut.
   - An `update_decision` that drops the marked option drops the mark and keeps the words.
4. **The Dispatcher and a Worker read the option as written, then a line "The user's own words: …".**
   - Words alone come with "(no option picked)". People read `Option “words”` in the chat, on Today's rows and in saved
     decisions. All of it is in `src/shared/opinion.ts`.
   - Rejected: joining the two into one string, which hides that the option was only half meant.
5. **An option the app itself acts on waits when words came with it.**
   - Running a script, updating the app, every choice about a held merge (T-0569, T-0674) and a paused loop's (T-0686):
     only the Dispatcher can tell whether "but after lunch"
     changes the yes, so the app does nothing and the Dispatcher is told so. A no works as before.
   - The Dispatcher cannot ask about a held merge again, so it hears that it goes back in from its row instead.
6. **Words not sent stay unsent when a card with one question is answered elsewhere.**
   - A phone button, a notification, Away or a deadline answers with its option alone. The Dispatcher hears of the draft
     only with a deadline, marked as not sent. A card with several questions is sent as it stands, words included, as picks are.
7. **On the phone a reply to a card with several questions is the words on the question that message shows.**
   - Not on the one the card is on by then: the computer may have moved it. Words already there are added to, never
     replaced; a message whose question is not known saves nothing and the card comes again.
   - It goes on to the next question; on the summary it is the note and sends. A card with one question takes a button or a
     reply there, not both: marking first would need a new kind of button on the phone.
