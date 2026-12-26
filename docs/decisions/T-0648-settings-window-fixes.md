# T-0648: UI fixes of the Settings window

Bundle 2E of the UI/UX audit (T-0612), all approved by the user. The choices left open:

1. **A row that counts under a switch names it in the settings table (`needs`); all are dimmed and disabled the same way.**
   - `syncNeeds` (`ui/settingsRows.ts`) reads the switch on the screen, so a row follows at once, before the save. It replaces the code that did this for the task-end sound only.
   - The rows of the voice, the mascot, "Hold from" and "Reply to artifact comments" keep their place and their values. Rejected: hiding them, which makes the pane jump.
   - With voice input off, a model download that is running cannot be cancelled until it is on again.
2. **Why an account was not added is said in the form, beside its button; a toast only when that form is gone.**
   - It goes when something is typed or another sign-in is picked, and when Settings closes. The token field is marked too.
   - A server of Ollama says it where the connection test does, until its address or key is typed again.
3. **Toasts stand at the bottom of the window while Settings is open.**
   - They stood above the composer that Settings covers, over the rows of the form.
4. **Escape in the Settings search clears the search first, then closes Settings.**
   - The search is a layer of its own (`addLayer`), so Back and Ctrl/Cmd+W do the same.
5. **The Ollama heading has no figure without a server.**
   - "0 / 4" is the limit of all accounts, not of servers. The Accounts pane keeps it.
6. **A usage read that fails takes the earlier figures off the screen.**
   - The error over old figures read as "$0 today". Rejected: keeping them with their time, a new element on the tab.
7. **The Jira email says "(Cloud)" in its label, not in a placeholder.**
   - A placeholder is gone once something is typed, and it read as an example address.
