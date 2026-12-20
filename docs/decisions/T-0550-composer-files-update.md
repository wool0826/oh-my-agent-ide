# T-0550: Worker composer parity, file chips, update chip

Items 9, 10 and 11 of the UX audit T-0544 (and the answer-target part of item 1).

1. **The Worker composer's "/" lists skills only; the Dispatcher's commands stay in the chat.**
   - A skill picked there goes to the Worker as a "Use these skills for this message" line after the text, kept per Worker until sent (`ui.presetWs`).
   - Why: Workers have no compact, clear or other Dispatcher command; offering them would do nothing or act on the Dispatcher.
   - Rejected: one shared command list for both composers.

2. **Forward stays on per Worker until it is turned off.**
   - `ui.wFwd` is a set of Worker ids; switching Workers shows each one's own state.
   - Why: the audit found turning it off after every message made a conversation with the Dispatcher listening need a click per message (follows T-0219).
   - Rejected: one global Forward switch for every Worker.

3. **A Worker-composer message that @-mentions another Worker is forwarded to the Dispatcher.**
   - Rule `namesOtherWorker` in `shared/mentions.ts`.
   - Why: only the Dispatcher can hand work to the other Worker; sent to this Worker alone, the mention went nowhere.
   - Rejected: sending the message to the mentioned Worker directly, which skips the Dispatcher's board.

4. **The decision the Worker composer answers is named by a chip in the composer; its × sends a normal message.**
   - The chip (`#ws-answer`, the reply chip's look) shows the question or plan's title; the tray head's "Send as message" link moved onto it, and "Answer it" stays in the head.
   - Why: the placeholder alone, gone once typing starts, let text answer a decision without the user noticing (item 1 of T-0544).
   - Rejected: never answering from the composer (the tray's cards stay the place for options; the text still answers on purpose).
   - A text that @-mentions another Worker is a message (rule 3), not the answer; skill chips are not sent into an answer and stay for the next message.

5. **The inspector's "Send message" button is gone.**
   - Why: it only focused the composer just below it (audit item 9).

6. **A file chip opens the same way on every screen: in the viewer when the viewer shows the file, else in its app; Ctrl/Cmd+click always in its app.**
   - Rule `fileOpens` in `shared/fileView.ts`. Off the chat, it switches to the chat, where the viewer is.
   - Why: the same chip opened in the viewer on the chat and in an external app elsewhere (audit item 10).
   - Rejected: a viewer on every screen, which changes their layouts. The shot viewer's "Open file" button is the app's always (`open-file-app`).

7. **An update has a chip in the top strip; the gear's dot is for a failed check only.**
   - Rule `updateChip` in `shared/updateChip.ts`: main's commits ahead, the build's step, the download's percent, the version once ready, red after a failure, nothing while idle or checking. Its tooltip is the status row's text.
   - A press restarts into a ready update while nothing works, else opens Settings > About. Its text folds away with the other chips in a narrow window.
   - Why: both meanings shared one dot on the gear, which opened the last pane, not the update (audit item 11). The update_app answer now tells the Dispatcher the progress shows on this chip.
   - Rejected: moving the source row to the settings' first screen: since T-0519 the app's own developer already gets main by default, and the move would change the settings layout.
