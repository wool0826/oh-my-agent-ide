136. **Notifications can be kept quiet: do-not-disturb hours, results off, and one sound per burst.**
    - **Why:** with the app running in the background all day (decision 117), every decision sounded and every finished task notified, at any hour, and a Worker that asked three things in a row made three sounds.
    - **Do not disturb** (Settings → Notifications, rule in `shared/notifyRules.ts`): two times, from and until, which may pass midnight. Inside them there is no sound and no OS notification. Nothing is lost: the decision is in the inbox, the tray counts it and the taskbar flashes. Both times empty turns it off.
    - **"Notify when a task ends"** can be switched off, leaving notifications for what needs an answer.
    - **Bursts:** notifications of one source (a Worker, or the Dispatcher) less than 20 seconds apart are one burst. The first sounds and notifies; the rest show in the inbox only. The window restarts with each one, so a Worker that keeps asking stays quiet until it has paused.
    - **Not held back:** a decision is never delayed or dropped by any of this, and its notification buttons (decision 118) are simply not there when the notification is not shown.
