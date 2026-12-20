# Telegram

Back to the [README](../README.md).

Optional, off by default: talk to the Dispatcher and answer decisions from your phone through a Telegram bot of your own. The app only calls out to `api.telegram.org` (long polling); it opens no port and needs no server.

1. In Telegram, open **@BotFather**, send `/newbot` and pick a name. It gives you a token (`123456:ABC…`). Then send `/setjoingroups`, pick the bot and choose **Disable**, so nobody can add it to a group.
2. In the app, Settings → Integrations → Telegram: turn on **Use** (Telegram chats are not end-to-end encrypted; the warning says so), and paste the token. It is kept encrypted by the operating system (Windows DPAPI, macOS Keychain) and never shown again.
3. Open the bot link the app shows (or send the bot `/start <code>`) from your own Telegram account, and confirm the name that appears in Settings. Only that account is answered; everything from anyone else is ignored.

What goes where:

- **To the phone**: decisions waiting for you (a permission with its command only beside its Allow and Deny buttons), task results with their summary and PR link, merged or closed PRs, errors, usage past the warning threshold and every account at its limit, automation results (silent, with Turn off), and the Dispatcher's answers to what you wrote from the phone. Each is a card: a state icon and the title in bold, a line of facts (state, Worker, `#T0199` task tag, repository), and the summary in a quote that folds when long; PR and other links are buttons. "Content" sends titles only or titles with summaries. Do-not-disturb hours, the rest of a burst, a review addressed, CI fixed and a closed PR come silently. Under the answers, a second row of buttons: Open on PC, Follow up (a result), Retry (a failed task), Answer here or Ask for changes (opens the reply box), Decisions under a Dispatcher answer; /status has Refresh and Stop, /inbox a button per decision, the hello /status, /inbox and the commands. A task's later news replies to its first message, and a Dispatcher answer to the message that asked.
- **From the phone**: words go to the Dispatcher as a message (a reply to a result goes into its thread); photos and files (up to 20 MB, no programs or shortcuts) go as attached files. Messages sent while the app was off wait for `/run` or `/drop`.
- **Decisions**: a question with two or three short options, and a plan (after its text), come with buttons; a reply in your own words answers a question too. A permission (force push, merge, a command) comes with Allow and Deny under what it would run, only with summaries on; "Allow for this task" and replies in words stay on the computer. Answered anywhere, the phone's buttons go away.
- **Commands**: `/status` Workers and tasks, `/inbox` decisions waiting, `/stop` stops the Dispatcher's turn, `/lock` turns requests and answers off until you turn them on again on the computer, `/help`.
- From the phone, the Dispatcher may not add repositories, add or remove automations, or put the computer to sleep.

To stop it: **Disconnect** in Settings forgets the account; **Use** off stops everything. If the token leaks, send `/revoke` to @BotFather, then paste the new token. The token works on one computer at a time: a second app on the same bot shows "In use elsewhere".
