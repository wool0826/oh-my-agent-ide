# T-0651: First start, memory editor and new theme

Built from the options the user picked on the mock-up (T-0632). The choices below are the ones it left open.

1. **A first start is no account and an empty chat.**
   - The rule is `gettingStarted` in `src/shared/firstStart.ts`. Someone with an account never sees the steps, whatever else is missing.
   - No account but a chat history (the last account was removed) still opens Settings on Accounts, as before: there is no empty chat to show the steps in.
   - Rejected: a stored "first start done" mark. An existing user would not have it after the update.

2. **The missing account is not a failed check of the computer.**
   - `failedChecks` leaves it out. It counted, so the first step (git, gh) could not be ticked before the second one (account) was done.
   - The dot on the settings gear stays while there is no account.

3. **Until the checks have run, the first step shows a spinner.**
   - It said OK for the first seconds of a start, before anything was checked.

4. **The first step's button opens the failed rows on About.**
   - The rows use the existing status rows; only the failed ones are opened.

5. **The form that adds an account comes right after the list while no account is signed in.**
   - With an account, the order stays as it was: warnings and budget first.

6. **Memory says "Loading…" until its first list came, and "Memory could not be read" when it failed.**
   - A later read that fails keeps the list already shown.
   - The open file does the same in the editor's placeholder, with Save off until the text is there. A kept edit (T-0631) is still shown when its file cannot be read.

7. **The memory editor has no minimum height of its own.**
   - 300px pushed Save out of a low window. It takes what the panel has left and scrolls inside.

8. **Import in the theme list opens the import, not the new theme.**
   - The editor remembers what it opened for (`te.start`), so "back to the start" returns to the same screen.
