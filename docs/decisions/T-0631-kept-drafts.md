# T-0631: Typed text is kept in the memory editor, the new-bot window and the quick message

Fixes three of the six places of finding 5 of the T-0612 audit. The other three (note, new script, ask a bot) follow.

1. **`Kept<T>` in `src/shared/drafts.ts` keeps what is typed in a field that leaves the screen.**
   - Chosen: the map inside the composers' `Drafts` became this base class, and `Drafts` extends it. A field gives it a key and says when its draft is blank.
   - Kept until the app quits. Only the composers' drafts are also written to disk (279), as before.
   - Rejected: a second store beside `Drafts`, and writing these drafts to disk, which the finding does not ask for.

2. **Each memory file keeps its own unsaved edit; it comes back when the file is opened again.**
   - Changes 0391 and point 2 of T-0607, which dropped the edit when another file was opened.
   - The file is read first and the edit merged into it with `keepAdded`, the merge Save does. Nothing goes to disk before Save.
   - When the file changed meanwhile, a toast says so, and whether its changes came into the editor or Save would write over them; so does the toast of a save that wrote more than the editor held.
   - A file that cannot be read shows its kept edit all the same, with the error.
   - Undo tidy on an edit that came back gives the file as it is now, not as it was before the tidy.
   - Rejected: asking before another file opens. It would stop the user at each file.

3. **The new-bot window: a click outside does not close it once something is typed, Escape, X and Back keep the text, Cancel drops it.**
   - One draft for each way in (Template, Custom, Builder) and for each bot's Fix with builder. A template only looked at is not a draft.
   - A save still running when the window is closed ends in the same draft: made, it goes; failed, it stays. A failure after the window closed is always said in a toast.
   - The settings of a bot already there get the click outside too. Escape and X still drop changes there, since the form starts from the saved bot.
   - Rejected: asking "Discard?" on Escape. It needs one more dialog, and nothing is lost without it.

4. **The quick message box empties only after a message that went.**
   - The box is hidden, not closed, so its own field keeps the text and the files; no draft store is needed.
   - A send that failed gives the text back also when the box was opened again meanwhile.
   - While a message is on its way the field is read-only: what is typed then would be in neither message.
