# T-0607: What is typed is kept, and success is said only on success

Fixes bugs 21 to 25 of the T-0595 audit, and its note on the voice limit.

1. **A call that can fail says it went well only when it did, and what was typed stays.**
   - Chosen: these places use `tryCall` and act on `ok`; on a failure the error shows and the field, editor or list stays as it was.
   - Why: `call()` never throws, so the line after it ran for a failure too.
   - Rejected: making `call()` throw. Every caller that relies on `undefined` would change.

2. **Saving a memory file merges in the entries that came into it since it was read.**
   - Chosen: the editor remembers the text it was opened with; `memory:write` takes it and keeps what was added to the file meanwhile. The editor then shows what was written.
   - A file open and not edited is read again when the memory view is shown.
   - Changes 0391, which let Save write over it. Opening another file still drops unsaved edits, as 0391 says.
   - Rejected: refusing the save, or asking. Both leave the merging to the user.

3. **The text of a comment on a changed line lives in the state, not only in its field.**
   - It is there after another tab, Refresh, marking the file seen and sending the other comments. Cancel, and Escape while the box shows, still drop it.
   - A click on another line of the same Worker's changes takes the text along; before, it was lost.
   - Each Worker has its own, like the comments already added.
   - When the changes are read again, the box follows its line by the line's text; if that text is gone, it goes to the nearest line. By position alone it would show, and be added, under another line.
   - Rejected: one draft per line. Several half-written comments would need a mark in the list of files.

4. **A panel is not drawn while a syllable is composed in one of its fields.**
   - Chosen: the check `keepInputs` makes (PR #135) is in `patchInto` too, so every patched panel has it; the Bots view and the Telegram group, which put text back by hand, ask before they do.
   - The Telegram group is patched in place, so its token field stays the same element.
   - Remove in a bot's dialog lapses by changing the button alone, not by drawing the form.

5. **The row chosen in the "@" list is found again by what it stands for.**
   - Chosen: rows have the key of their mention instead of their position; a redraw keeps the chosen one. Typing still goes to the first row.
   - A chosen row that left the list gives way to the one in its place.

6. **The voice limit is checked by an interval, once a second.**
   - Why: a hidden or minimized window draws no frames, and the check was in the frame.
   - Rejected: one timer of five minutes. It counts from its own start, not by the clock the row shows.

7. **"While you were away" is worked out once, with the first state the window gets.**
   - Found with the audit's own test (W6), outside its 44 bugs: the answer to `state:full` could come before the first pushed state, and then nothing asked for the card.
   - Rejected: only the answer to `state:full`. A pushed state that comes first is already drawn.
