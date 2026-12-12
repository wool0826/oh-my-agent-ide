# T-0347: Ask a bot from its home, and run a bot from outside the window

1. **`Ask <bot>` sends one Dispatcher turn of the bot's own; it is not a session of its own** (follows 362, T-0343).
   - The words go to `dispatcher.send` as `via 'desktop'`, with an `AutoRun` of `bot` and `ask: true`. They wait like the bot's trigger runs and start once the Dispatcher is idle.
   - The Dispatcher reads the bot's job, memory and repository first (`botNote(..., ask = true)`), and its first line says the user is asking. It hands work to a Worker only when the message asks for that.
   - The chat shows only what the user typed.
   - Rejected: a session per bot. Decision 362 rejected it already: it would be one more conversation to follow, and it would not have the Dispatcher's tools.
2. **After `Ask`, the window opens the chat, because the answer appears there.** The text in the box is kept if sending fails.
   - The box is the side-question composer (`composer sq-c`), sticky at the foot of every Bot Home tab. A redraw keeps what is typed in it, the caret and the focus, as long as it is for the same bot (`keepAsk`).
   - Enter sends, Shift+Enter adds a line, and nothing is sent while an IME is composing.
3. **A question is kept among the bot's runs as `ask: true` with `auto: ''`. It shows under Runs › Ask with no Rerun, and is not counted as the bot's Last run.**
   - Done and Failed count only the runs a trigger fired, so the Last chip and its error band still describe the bot's own work.
   - A question's result reads `Answered`, or `Failed`.
   - Known limit: a script bot's Runs tab lists script runs, so a question to one is not listed there. It is still in the chat.
4. **A paused bot still answers a question; a removed bot's waiting question is dropped** (follows T-0341).
   - Pausing stops the bot's triggers. A question is the user acting now, so `nextBotRun` tells the hold check whether a waiting run is a question.
   - The phone gets no message for a question. Only runs a trigger fired go to Telegram, because the question was asked at the computer.
5. **Run from: the app's own program with `--bot-run <name>`, shown in the bot dialog with a copy button.**
   - The task's `oma bot run <name>` needs an `oma` command, and the app does not install one. So the line is what runs the app on this machine:
     - the packaged program, or `electron <app folder>` in a development checkout
     - then `--bot-run`, then the bot's name, or `<name>` while a new bot has none
   - Quoting: Windows uses PowerShell's, with `&` before the program; other platforms use POSIX quoting (`shared/botCli.ts`).
   - The line follows the name as it is typed, without redrawing the dialog. It is cut at its start (`direction: rtl` with an ellipsis), so the bot's name stays in view in a narrow dialog.
   - Rejected: installing an `oma` shim on the PATH. That needs an installer step on both systems, which is outside this task.
6. **A second launch with `--bot-run` runs the bot in the app already open and does not bring the window forward. A first launch runs it once the bots are loaded.**
   - It behaves like `Run now`. A bot that is unknown or paused does not run, and the reason goes to the chat as an error (`runFromLaunch`).
   - A launch that comes in before start-up finishes is queued (`botsReady`).
7. **The Telegram switch now covers `/bot <name>` as well as sending results.**
   - `/bot <name>` runs the bot when Telegram requests are on, the bot's switch is on, and the bot is not paused. Otherwise it says why.
   - `/bot` with no name lists the bots it can run.
   - A `/bot` sent more than 10 minutes ago does not run, for example when the computer was off. The reply says to send it again. A run started late could act on a state that has changed since. Old text messages are held to confirm the same way.
   - The command takes the first word after `/bot`. Bot names use only `a-z`, `0-9` and `-`, so one word is always enough. Both the command and the CLI line use the saved form of the name (`cleanBotName`).
   - Rejected: a separate "runs from Telegram" switch. One switch per channel is enough. A bot that sends to the phone is the one the user follows there.
