# T-0486: Dispatcher tools notify_user, run_script, withdraw_decision and update_decision

1. **notify_user puts a 🔔 note in the Dispatcher chat and sends it to the phone whatever news kinds are on.**
   - On the phone it is the bot's own message (outbox.answer), like a command's answer: a note the user must see should
     not depend on which news kinds they switched on. Without Telegram it is only in the chat, and the tool says so.
   - At most 3 an hour; the same words (case, spacing, end punctuation aside) within 6 hours are not sent again, and
     the tool tells the Dispatcher why (shared/boardAsks.ts). The count lives in memory: a restart starts it over.
   - Rejected: a new news kind with its own switch in Settings (a screen element the request did not ask for).

2. **run_script only posts a card; the user's run answer runs the saved script exactly as the card showed it.**
   - Only a saved script by name (any case), with repo only when several places share the name; never a command.
   - The card is a Dispatcher card with `userOnly: true` (Away never settles it, T-0335), the command in `code`
     (desktop) and in the phone card's quote, and the two options Run / Don't run. Telegram buttons come from T-0461.
   - The answer, from any place (inbox, phone, chat, notification), goes through userAnswer: Run starts the script
     with `ask`, so its [Shell run] result is the Dispatcher's next turn instead of a "[Decision answer]"; Don't run is
     a plain "[Decision answer]". A script edited or removed after the card was posted does not run, and the
     Dispatcher is told to ask again.
   - A second run_script for the same script while its card waits points at that card instead of a new one.
   - close_decision refuses a run_script card: the Dispatcher passing on the user's words is not their Run press.
   - On the phone the Run button comes only at the summary level, under the command; at the title level the card
     opens the app, as a permission card does.

3. **withdraw_decision removes the card through the existing withdraw; update_decision edits it in place.**
   - Withdraw reuses decisions.ts withdraw (T-0352/251): out of the inbox, the phone message edited to "withdrawn"
     without buttons, and answer() finds nothing, so no late answer goes through. The chat gets a "withdrawn" event
     with the reason (new event kind `withdrawn`).
   - Update changes question, options (recommended first), background and refs; the phone message is drawn again
     with the new text and buttons, or told again if it had not gone yet (Outbox.revise). The OS notification
     already shown is left as it is. A message still on its way is drawn again once it lands. A card Away is
     judging cannot be changed.
   - Left as is: a phone message about the card that went without buttons keeps its old text.
   - Only the Dispatcher's own open cards. A run_script card cannot be edited: the approval is for the command it
     shows, so a new command is a new card.
