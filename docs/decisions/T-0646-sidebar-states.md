# T-0646: Left sidebar states and decision records

The user approved audit findings 7, 11, 12 and 13, and chose that the left menu marks only the screen that is open.

1. **A command is named by the command wherever its decision is one line of text.**
   - `decisionName` in `src/shared/workerState.ts` gives its first line that is not a comment, with "…" when more lines follow. The user's answer, Away's and a deadline's use it in the chat record; the sidebar, the board and the lists get it through `askLine`.
   - "$ " stays in front, as on the tray's card, so the line reads as a command without the question.
   - Left: plans, questions and scripts keep their title, and another permission its title with its target.
2. **A command loses its credentials before it goes into the record.**
   - The masking for history search, exports and diagnostics (`redact`) missed what commands hold: `--token x`, `AWS_SECRET_ACCESS_KEY=x`, `-u user:x`, `mysql -px`, a database URL, a piped password. `redactCommand` beside it adds these and then uses the same list.
   - Its rules are for commands only. In other text the same shapes are mostly harmless ("MAX_TOKEN=4096"), and an export would lose them.
   - It masks the whole command and cuts it afterwards, so a cut never leaves half of a secret. Rather too much than too little: a user id after `docker run -u 1000:` is hidden too.
   - Not masked: the card itself, which must show what is allowed, and the Worker's own conversation, which lists every command it runs. A secret with nothing to tell it by (`deploy hunter2`) stays.
3. **A PR's row says what holds it up, by the rules of the result card.**
   - `prMark` in `src/shared/mergeQueue.ts` uses `mergeGoing`, `mergeWait` and the words of the card's badges. The icon keeps the PR's shape and changes its colour: red for a conflict or failed CI, orange for requested changes.
   - A conflict comes before running CI: it stays when the checks end. A PR that waits for a review or can be merged reads "in review" as before.
   - Rejected: the card's badges in the row. They do not fit its width.
4. **The left rail rings only a button that opens a screen, while that screen is open** (changes 0334, 0339).
   - That is Today; a section is a place in the panel, not a screen. The mark that followed the scroll is gone with its code. Today's ring stays while the panel is put away.
   - Pressing a section's button twice still puts the panel away (T-0256). Once the user scrolls the panel, the first press goes back to the section.
5. **A decision's row is ringed only in the chat, where its card is** (changes 0381).
   - On another screen the ring named a card that was not in sight, beside the ring of the open screen.
