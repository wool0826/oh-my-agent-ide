# T-0630: The file viewer's header: its menus and the file's name

1. **The zoom, open, show and copy buttons and the size and time are left out up to a 680px viewer, not 520px.** Changes decision 5 of T-0502.
   - Why: at the viewer's default width (544px) they left the name 48px. The buttons' actions are in the More menu, which now opens.
   - The More button shows at every width, as before: the rule that hid it in a wide viewer never applied (`.btn` came
     after it), so it is gone rather than put to work, which would take a button away.
   - Rejected: a fixed minimum width for the name. The name already gets all the room the header has left; a minimum would push the last buttons out of the narrowest viewer (304px).
2. **When not even the end of the name fits, the header cuts both parts of it with an ellipsis.**
   - Only in this header: the rule of `.nm` (the end is always whole) stays for the tiles and chips, which have the room.
3. **The outline button counts as a menu's button at every width; where the outline is a column, its press closes an open menu itself.**
   - Rejected: a selector that follows the viewer's width, a second copy of `tocAsColumn`.
