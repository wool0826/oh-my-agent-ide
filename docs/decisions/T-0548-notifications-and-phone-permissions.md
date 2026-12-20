# T-0548: Decision notifications open their card, and permissions are answered from the phone

1. **A click on a decision's OS notification opens the window at that card (follows 118).**
   - The click sends `open-decision`, and the window runs the same `goto-decision` action as the card's sidebar row:
     the Worker's own panel when it is open there, else the tray over the Dispatcher's composer, with the card
     selected and focused. Settings, a sheet over the window, closes first.
   - A decision's notification is kept until the decision is settled, and is then closed. A Windows toast that timed
     out still waits in the Action Center, so its click and buttons must keep working there, and an answered card's
     toast must not stay to be answered again. An edited decision closes its notification too, so an old button
     never answers with a replaced option.
   - The "keep it after a timeout" check stays in `src/main/notify.ts` with no unit test: it is one comparison on
     Electron's close reason, wired to the notification object, with nothing to share.
   - Rejected: `Notification.handleActivation` for clicks after a restart. On Windows a click on a toast starts the
     app, which opens its window anyway, and the decision may be gone by then.

2. **Windows toasts carry the same buttons as macOS notifications, through Electron's own `actions` (follows 118).**
   - Electron 45 supports `button` actions on Windows; only `selection` is Windows-only. So the existing buttons
     (Allow / Deny on a permission, a short question's options) now show on Windows toasts too. The `action`
     handler reads `actionIndex` from the event details; the second argument it used is deprecated.
   - A saved script to run (run_script, T-0486) no longer gets notification buttons. Its card runs it only as shown,
     and the notification does not show the command. A click opens the card where the command is.
   - Rejected: a hand-written `toastXml`. It would replace Electron's activation wiring and need its own handling of
     the button presses, for the same two buttons.

3. **A permission on the phone offers Allow and Deny under what it would run, at the "With summary" level only (changes 251 and 246).**
   - The user asked for permission cards to be answered from the phone like other decisions.
   - The buttons follow the run_script rule (T-0486): the message shows what would run (the command or files), the
     card's What / Why / Risk lines, and the Allow and Deny buttons, only when answers from the phone are on and the
     level is "With summary". At "Title only" it is still "Permission request" with no command and no buttons.
   - "Allow for this task" stays on the computer: it grants more than the one call shown.
   - A reply in words still never answers a permission (`answersByReply`). The settled message shows only the
     answer, not the command.
   - The command is shown whole, never cut: a cut command could allow more than the phone shows. Past 1000
     characters (`PHONE_COMMAND_MAX`) the message has no command and no Allow / Deny, only "Open on PC".
   - What this changes: the command text now goes to Telegram by default (summary level, answers on). The user can
     turn it off with "Answer from the phone" or "Title only" in Settings.
   - Unchanged: run_script cards and `needs_user` cards. A phone press is the user's own answer, as before.
   - Rejected: buttons at the title level. The phone would never show what is allowed.
