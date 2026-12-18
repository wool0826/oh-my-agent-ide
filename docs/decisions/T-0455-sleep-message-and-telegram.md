# T-0455: Sleep when done tells the phone, and is armed from it

1. **Right before the sleep, a short message goes to the chat and to Telegram, and the sleep waits for Telegram a few seconds at most** (follows 239).
   - Chosen: the time, "all work finished: going to sleep", then a line of the tasks that finished since the arm
     (done or with a PR open) and one of the failed ones, five named at most and the rest counted (`sleepNote`,
     `finishedSince` in `shared/autoSleep.ts`). The chat gets it as one event line; the phone as a 🌙 note.
   - How: `tellThenSleep` waits for the outbox's `sendNow` (resolves once Telegram took it, or false when it is not
     connected or gave it up) for at most `SLEEP_TELL_MS` (8 s), then runs the sleep command; a failed or stuck send
     never stops the sleep. `sendNow` goes whatever kinds of news are switched on, silent in do-not-disturb hours.
   - The note goes before any news still waiting and is never pushed out of a full queue; one dropped anyway, or cut
     off by a disconnect, resolves false at once.
   - What finished: tasks done at or after the arm, including one that finished before and again after it (a
     follow-up or a CI fix); failed ones by when they failed (a failure sets no `finishedAt`); stopped tasks left out.
   - Once the countdown has run out the sleep comes, even if work or a phone message starts in those seconds (the
     message already said so). Armed again meanwhile, it is turned off: this sleep answers it.
   - A cancelled countdown sends nothing: the message is part of the sleep itself.
   - Rejected: telling the phone when the countdown starts (the user asked for the moment it sleeps; a cancel would
     then need a second message); sending through `tellRemote` news kinds (a user with results off would not hear).

2. **The Dispatcher may turn sleep when done on or off in a turn from Telegram** (changes 250, follows 239).
   - Chosen: `sleep_when_done` leaves the tools a phone turn may not use. It was refused there because the sleep cuts
     the phone off; the user now asks for it from the phone, and the message in 1 tells the phone when it happens.
   - Still only on the user's word: the tool says so for both the window and Telegram, and forwarded material in a
     phone turn stays something not to follow (250).
   - The countdown and the sleep run in the main process, so they go on with the window hidden or not looked at.
     From the phone it is cancelled by asking the Dispatcher (on: false), as the tool now tells it.
   - The arm's log line says "Dispatcher (from Telegram)" for a phone turn.
   - Tests: e2e `@fake sleep on|off` calls the same code as the tool, in a turn from the Telegram stand-in.
