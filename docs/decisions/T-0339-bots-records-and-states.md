# T-0339: Bots records and states (option 1, PR A)

1. **A trigger bot keeps its own runs: the last 50 automatic turns, on the bot.**
   - `Bot.runs` gets `{ at, end, auto, chat, ok }` when a turn the bot's automation started ends (`dispatcher.tellRuns`).
   - Why: the last-run chip needs it now, and option 2's run list (#19) builds on it.
   - Rejected: reading the chat history for the bot's turns each time it is drawn. It is slower, and the chat is trimmed.
2. **The last-run chip sits in the trigger chip row.**
   - A script bot's last run is its script's newest run. The chip opens the Runs tab.
   - A trigger bot's last run is its newest turn. The chip opens that chat.
   - On a script bot's Runs and Script tabs, the chip row stays above the tabs.
   - A bot with a last run but no trigger no longer shows "No triggers".
3. **Needs setup is a state of its own: a script secret with no value.**
   - It ranks after a changed script (approval) and before failing (error). Its mark is a key, its tone is a warning, and it counts on the rail as a decision does.
   - `BotWatch.missing` is kept up to date when the app starts, when a package is installed, when a secret is set, and when a script runs.
   - A value that can no longer be decrypted (a copied profile, a locked keychain) counts as missing. Why: the fix is the same, setting it again.
   - An unreadable version keeps what was known. Its run fails on its own.
4. **The timer does not run a script with a secret to set; Run now still does.**
   - Why: each timed run would only fail with "Secret missing" and back off. That turned a setup task into an error state.
   - The next-run time is hidden while the secret is missing.
5. **The missing secret is a row in Needs your decision.**
   - The row has the secret's name and an icon button. The button opens the Script tab with the secret's field focused.
   - The row is not a decision card, because nothing waits on an answer. Setting the value clears the row.
6. **A bot run held by a usage limit shows as "Usage limit · reset time" (or "Accounts off").**
   - It shows on the sidebar row and on the home pill, and the row hides its next-run time.
   - The wait is its own state part (`botWait`), not part of `dispatcher`. Why: `dispatcher` changes on every turn, and the bot panels should not redraw with it.
   - A cut-off turn's parked bot runs count. Runs queued behind it count only while no account can run.
   - The state is not counted on the rail, because there is nothing for the user to do. Follows T-0319.
7. **The bot memory size goes in the home footer as `Memory 1,620/1,500`, in the Memory view's format.**
   - Over budget, the size is in warning colour. Follows T-0335's budget.
   - Sizes are cached by the file's mtime and size, so a state push does not read every file again.
8. **With fake agents, accounts a test gives the Dispatcher hold it at their limit.**
   - Without accounts, fake mode runs as before.
   - Why: this lets e2e reach the usage-limit wait. A new `e2e:limit` hook marks every account limited until the given time.
   - The wait's rule is `botWaitOf` in `shared/autoRuns.ts`.
