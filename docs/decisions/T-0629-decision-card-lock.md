# T-0629: Decision cards just shown, written answers and Tab

The user decided that every newly shown decision card takes no answer for its first 0.5 s, by mouse and by keyboard, and
that text written for one question of a card answers only that question.

1. **The lock belongs to the place that shows cards, not to one card.**
   - When the cards of a tray, of Today or of the picture viewer change (one arrives, goes, opens or comes back into
     sight), every answer there waits 0.5 s: any of these can move another card under the pointer.
   - Rejected: a time per card. A card known for long still slides under the pointer when the one above it goes.
2. **A press is dropped by when it began.**
   - A mouse button or key already down when the card showed never answers it, however late it is let go.
   - A dropped press is not kept, and nothing on the screen changes for it: the lock has no look of its own.
3. **Going between the questions of one card is not locked, its summary is.**
   - Picks can be changed until the card is sent, so quick picking stays quick. The summary holds the button that sends.
4. **Next, its shortcut and a notification lock the card they lead to, even if it was open before.**
   - The app put the focus there, so a key meant for another field must not answer it.
5. **Text on the summary goes along as a note.** (follows T-0500)
   - The picks are sent with a last line `Note: …`; before, the text replaced them all.
   - Text not sent yet stays with its own question and comes back when the user returns to it.
6. **The phone shows a long written answer shortened.**
   - The Dispatcher gets it whole. The message keeps its buttons within Telegram's length limit.
   - Left as it was: a Telegram reply in words to a card with several questions still answers the whole card, since a
     reply does not name a question.
