117. **The app keeps running with its window closed.**
    - **Why:** closing the window quit the app on Windows, which stopped every Worker, the automations and the PR watch. The point of the app is to hand work over and leave it.
    - **Closing hides:** with "Keep running when the window is closed" on (the default), the close button hides the window and everything goes on. A tray icon brings it back with a click; its tooltip and menu say what is going on (decisions waiting, Workers at work, tasks queued) and hold Open and Quit. The first time the window is hidden in a run, a notification says the app is still running.
    - **Quitting** is the tray's Quit, Cmd+Q, or the OS shutting down. `closeAction` in `shared/tray.ts` is the rule. If the desktop gives no tray icon, closing quits as before, so the app can never be left running with no way to reach it.
    - **Start at sign-in** is a separate setting, off by default. The OS starts the app with `--hidden`, so it sits in the tray until opened. Only the installed app registers itself, not a development run.
    - **macOS:** the Dock badge shows the number of waiting decisions.
