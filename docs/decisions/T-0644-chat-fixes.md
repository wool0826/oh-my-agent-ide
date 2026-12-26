# T-0644: Chat, tray, composer and bell fixes

The user set the 720px bubble width and that the bell counts the results not seen yet. The rest was chosen here.

1. **A field keeps its text by carrying `data-draft="<key>"`.**
   - One module, `src/renderer/ui/fieldDrafts.ts`, over the shared `Kept` (follows T-0631): a redraw stores what its fields
     hold and puts it back. Notes, note edits, script forms and Ask of a bot use it.
   - Saved, sent or cancelled drops the text. Text written while the save was on its way stays, and so does
     the open edit.
   - Rejected: a map per form, which is the copy the shared module is there to avoid.
2. **An open note or script edit stays open when another tab is chosen.**
   - The tab switch used to close it and lose the text. Kept closed with its text, the edit would be out of sight.
3. **The bell counts results newer than the newest one that was on screen; the mark is kept in the window's storage.**
   - Seen means the inbox is open in the chat view, not under Settings, and the window is not hidden. With no mark yet, old results are not new.
   - The list opens with as many pages as the count takes, newest first, so what opens matches the number.
   - Its badge has the accent colour: the ask colour is for what waits for the user. Changes the badge of T-0229; waiting decisions
     keep their counts in the tray, the toolbar and the left sidebar.
   - Rejected: a dot on each new result, a new element nobody asked for.
4. **`--read-max` (720px) is the limit of bubbles, sent chips and the cards in the decision tray.**
   - The tray keeps the composer's width, so its head and its resize edge stay in line with it.
5. **The cover behind the open tray reaches 8px over it, and the thread keeps 38px under its end.**
   - It hid the lower edge of the last message: the cover reached 16px, the room was less.
6. **A hand-out without a Worker names the task's own repository and opens its place in the queue.**
   - The same way in as the sidebar and the board (`refJump`). A task cancelled before it had a Worker opens nothing.
7. **Fields that grow are fitted again by `field.ts` itself when the text size, the font or their width changes.**
   - Every such field gets it, a hidden one once it shows. Rejected: a call for each field in the settings code.
