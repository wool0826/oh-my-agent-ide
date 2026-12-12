# T-0341: Bots triggers, templates, model and builder (option 1, PR C)

1. **PR comment watches conversation comments on PRs only.**
   - It reads `repos/<slug>/issues/comments` (newest 30), which holds comments on PRs and issues, and keeps the ones on a `/pull/N` URL.
   - Left out: the signed-in user's own comments, Bot accounts, and comments on the app's own PRs (their Workers already hear review comments).
   - When the login cannot be read (`gh api user`), the watch is skipped for that round instead of firing on the user's own comments, which could loop when the bot answers.
   - The login is read again every 15 minutes, so a `gh auth switch` is picked up.
   - A poll sees the newest 30 comments of the repository; on a very busy repository a comment can fall out between two polls. Accepted: the watch is a nudge, not an audit.
   - Rejected: inline review comments (`pulls/comments`). They come in bursts with a review and are what the Worker's own review handling reads.
2. **Merge conflict fires once per PR head.**
   - It reads open PRs with `mergeable`, keeps `CONFLICTING`, and leaves out the app's own PRs (their Workers rebase them).
   - The id is `number@head`, so a PR that is fixed and conflicts again after a new push fires again; an unchanged conflict does not.
   - It takes a branch like Merged and CI failed: the base branch.
3. **Security alert uses Dependabot alerts.**
   - `repos/<slug>/dependabot/alerts?state=open`; the title is `severity · package: summary`.
   - Rejected: code scanning and secret scanning alerts. They need other permissions and are off on most repositories.
4. **The five new templates.**
   - Dependencies: weekly Monday 09:00, Plan first.
   - Security check: Security alert, Plan first.
   - Docs upkeep: weekly Friday 10:00, Plan first.
   - Stale PRs: weekdays 10:00, Auto; its job says to change no code.
   - Daily digest: weekdays 09:00, Auto; its job says to change no code.
   - Why: the ones that change code plan first; the read-and-report ones run on their own.
5. **A bot's model applies to its tasks, not to its builder.**
   - `Bot.model` (null: the Worker model of the settings). `createTask` uses it for the bot's tasks; a `model_id` the Dispatcher passes, or a design task (`model: fable`), still wins, and a model not in the list is ignored.
   - A bot builder task keeps the usual model: it changes the bot, it is not the bot's work.
   - The bot's home shows the model its tasks run on in the header line (the Worker model when it has none), instead of the Dispatcher model it showed before.
   - Rejected: a model for the Dispatcher's turn of the bot. The turn is the Dispatcher's own session.
6. **An approved script runs once right away (follows T-0312).**
   - `botWatch.install` ticks right after, so the first run sets the base now instead of at the next 30 s tick. It waits like any due run for a free slot, a secret and an unpaused bot.
   - A rollback installs too, so it also runs right away.
7. **A draft row is only for a new bot's proposal.**
   - In the sidebar's Bots section and the Bots view list, after the bots: `name`, `repo · v1 to approve`, a pencil mark; it opens the card.
   - A proposal for an existing bot already shows in that bot's Needs your decision.
8. **The builder chip names the version it is writing.**
   - Shown while a bot builder task of the bot is queued, running, blocked or waiting: `v<current+1> · W-xx` (the task id before a Worker is picked). It opens the Worker.
