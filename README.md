# Oh My Agent IDE

Tell a Dispatcher what needs doing in one window, and it hands the work to Worker agents. You see only the decisions that need you and the results. Built with Electron and the Claude Agent SDK; runs on Windows and macOS. The UI is in English by default, with Korean available in Settings.

![Oh My Agent IDE main window: the sidebar with decisions, running Workers with their step progress and PRs in review; the Dispatcher chat with result cards; usage rings in the toolbar; the Inbox with a plan to approve and a command to allow](docs/images/main-screen.webp)

The main window with sample data (taken at 0.9.0): the sidebar lists what waits for you, running Workers grouped by repository with their step progress and PRs in review; the chat holds the Dispatcher conversation and result cards; the toolbar has the Next button, search and a usage ring per account (5-hour window outside, 7-day inside); the right side's Inbox holds decisions (a plan to approve, a command to allow) and results, next to the Memos and Automations tabs.

| | |
|---|---|
| ![Two Workers side by side, each with its conversation and composer](docs/images/workers-side-by-side.webp) Two Workers side by side | ![The task board: columns from waiting on you to done today](docs/images/task-board.webp) The task board (fifth view) |
| ![A result card with a before and an after screenshot and a PR chip](docs/images/result-shots.webp) A result card with before/after shots | ![An opened screenshot zoomed in, with zoom buttons and its percentage](docs/images/screenshot-viewer.webp) The screenshot viewer, zoomed |
| ![The Memory view: files with their digest budgets, and a repository note opened](docs/images/memory.webp) Memory, with each file's digest budget | ![The Automations tab with a new automation and its trigger menu: schedules and GitHub events](docs/images/automations.webp) Automations: schedules and GitHub events |
| ![The usage popover: each account's 5-hour and 7-day windows, when each resets, and how often they are read](docs/images/usage.webp) Usage per account and window | ![The chat composer recording: a red dot, the level, the time and the heard words in the input](docs/images/voice-input.webp) Voice input recording into the composer |
| ![Settings, Accounts pane](docs/images/settings-accounts.webp) Settings › Accounts | ![Settings, Voice pane: the switch, key, language, speech model and vocabulary](docs/images/settings-voice.webp) Settings › Voice |
| ![Settings, Notifications pane with the Telegram group](docs/images/settings-telegram.webp) Settings › Notifications › Telegram | ![The command palette searching for "set"](docs/images/palette.webp) The command palette |

The pictures are made with fake agents and sample data by `npm run readme:shots` (`test/e2e/readme-shots.mjs`), in the dark theme on Windows.

Decisions made during implementation are in [docs/DECISIONS.md](docs/DECISIONS.md). The design system (an audit of the current UI, the v1 "Graphite Glass" spec and tokens, and a self-contained `design-system.html`) is in [docs/design-system/](docs/design-system/README.md); the app's styles are built on its tokens. What has to be checked by hand with real accounts, because no automated test can reach it, is in [docs/REAL-USE-CHECKLIST.md](docs/REAL-USE-CHECKLIST.md).

## Install

Download the installer from [Releases](https://github.com/wool0826/oh-my-agent-ide/releases/latest) (0.9.0 is the latest): `OhMyAgentIDE-Setup-<version>.exe` for Windows, `OhMyAgentIDE-<version>-arm64.dmg` for macOS on Apple silicon (no Intel build). The installers are unsigned:

- Windows: if SmartScreen appears, choose "More info → Run anyway". Later versions download in the background and install when you quit.
- macOS: the app is not notarized, so the first launch is blocked. Open System Settings → Privacy & Security → Open Anyway, or run `xattr -dr com.apple.quarantine "/Applications/Oh My Agent IDE.app"`. A newer version shows as a link to its release page.

The app needs `git`, and the GitHub CLI (`gh`) signed in for PRs; Settings shows what is missing. Claude accounts are added with a token from `claude setup-token` (Claude Code), a ChatGPT account through the Codex CLI.

To build the installer yourself (Node.js 24, as CI uses): on Windows `npm install` then `npm run dist:win`, which writes `release/OhMyAgentIDE-Setup-<version>.exe`; on a Mac:

```bash
npm install
npm run dist:mac
```

## First run

Settings opens. Sections are on the left. The Status group at the top of General shows what this computer still needs (git, the GitHub CLI and its sign-in, an account, a writable home folder) and how to fix it; a red dot on the gear means one of them is missing. "Save report…" under Diagnostics there writes a text file describing the app and the end of its log, with tokens and the names of your company's hosts removed, for when something goes wrong. Changes are saved as you make them; a new IDE home folder is used after a restart.

1. **Accounts.** Up to 4. For each Team or Enterprise account, run `claude setup-token` in a terminal and paste the token, then pick its plan. To use the Claude Code login already on this PC, choose "Use this PC's login". To use a ChatGPT account, install the Codex CLI, sign in with `codex login`, and choose "ChatGPT (Codex)": the app runs your Codex CLI and stores no token for it. One ChatGPT account can be registered.
2. **General.** Language, IDE home folder (clones, worktrees, results and memory live here; default `~/oh-my-agent-ide`), company GitHub host such as `github.company.com` (log in first with `gh auth login --hostname github.company.com`), and how long idle Workers stay before they are archived.
3. **Display.** Appearance (dark, light, or the system's), the font and the text size.
4. **Notifications.** Two switches: one for when your answer is needed, one for when a task ends (done or failed, with its PR; a click opens its result card). Each has its own sound: a soft falling tone when a task ends (or another, or none), and the sound played when a decision is needed (built-in chime, bell, ping, your own file, or none), and its volume. Do-not-disturb hours (for example 22:00 to 07:00) silence the sound and the notifications without hiding anything from the inbox; while they are on, a moon beside the gear at the bottom of the sidebar says until when. Several decisions from one Worker within a few seconds sound once. The Telegram group is here too (see [Telegram](#telegram)).
5. **Voice.** Off by default. Turning on voice input downloads the speech model once (whisper.cpp large-v3-turbo, 5-bit, about 0.6 GB, from Hugging Face, with progress and cancel). Also here: the key (Ctrl+Shift+M, ⌘⇧M), whether it works by tap, hold or both, the language (Korean, English or auto), "Fix names with Claude", and the vocabulary: your own words, and the words taken from the work, within Whisper's prompt budget (shown as tokens).
6. **Memory.** Optional remote for the memory git repository: the clone URL of a private repository, such as `https://github.com/me/agent-memory.git` or `git@github.com:me/agent-memory.git`. The app merges what the remote holds and pushes what it lacks at launch and after each memory change, so several PCs can share one repository; the result of the last sync is shown under the address. Leave it empty to keep memory in a local git repository only.
7. **Models.** The model for the Dispatcher, for Workers, and for design work, picked from the models your accounts can use. The list is read from the Anthropic API, so new models appear without an app update.
 With a ChatGPT account registered, the list also has the models Codex offers it; an agent set to one of them runs on Codex. On Codex there is no plan-first step, no self-review and no cost estimate, and a usage limit makes the work wait for the reset.

## Using it

- Say what needs doing in the chat. Use `@repo` to pick a repository.
- Start a line with `!` to run it in a shell instead (PowerShell on Windows, your login shell elsewhere, with your `~/.zshrc` / `~/.bashrc` or PowerShell profile loaded so your aliases work; Settings → "Load shell profile for ! lines and the terminal" turns that off), in the IDE home or a registered repository picked beside the line. The output shows in the chat as it comes, and goes to the Dispatcher with your next message; it does not start a turn by itself. Esc, or Backspace on an empty line, goes back to a message.
- Press Ctrl+` for the side terminal, under the chat: your own shell (PowerShell 7, Windows PowerShell or the Command Prompt on Windows; your `$SHELL` on macOS) in a real pseudo terminal, so prompts, passwords, REPLs, `vim`, `less`, `top`, `ssh`, colours, Tab completion and the arrow keys work, and `cd` stays. Each + opens a tab (▾ picks the shell), in the folder chosen beside it; `exit` closes it, an ended tab starts again with ↻. Keys go to the shell, except Ctrl+` (put it away), Ctrl+PgUp/PgDn (tabs) and copy and paste: Ctrl+Shift+C/V, or Ctrl+C with text selected and Ctrl+V, as in Windows Terminal (⌘C/⌘V on macOS); a right-click copies the selection or pastes. Ctrl+Shift+F (⌘F) finds text in it, Ctrl+click (⌘-click) opens a link. Nothing typed or printed there is logged or sent to the Dispatcher. If the terminal module cannot load, or with `OMA_PTY=0`, it runs one line at a time as before.
- Press Ctrl+J (⌘J on macOS) for a side question: a separate Claude Code session with read-only tools, in its own panel, so the Dispatcher's context stays as it is. "Send to the Dispatcher" puts the answer on the composer as a quote for you to send; "Save as memo" keeps it. Closing the panel forgets the thread.
- Usage in the toolbar is read again every 5 minutes; pick 15 or 30 minutes, or only by hand, in its popover (there is no 1-minute option, since each read of a token account costs a small request). For a token account the usage endpoint refuses, both windows are read from the limits a one-token request reports. Each window in the popover (Ctrl+Shift+U, ⇧⌘U) shows when it resets, with its day and time zone, and a forecast of when it runs out at the recent pace. Past 90% (80% or 95% in Settings → Accounts) a chip before the rings says the window, its use and when it runs out, with one notification; at a limit it says when the account comes back.
- Press Ctrl+Shift+Space (⌘⇧Space on macOS) anywhere to open a small box, type one line and press Enter: it goes to the Dispatcher like a chat message, without bringing the window up. Type `@` and the start of a repository's name and press Tab to finish it, drop files on the box to send their paths along, and use Up and Down for lines sent before. Change the shortcut, or clear it to turn this off, in Settings → General. Starting the app again with `--quick` opens the same box.
- Register repositories by asking, for example: "Clone github.company.com/payments/billing and register it. It runs the settlement batch."
- Drag files or folders onto the chat (or onto an open Worker conversation) to attach their paths, or pick them with the round + at the left of the composer (Ctrl+U, ⌘U). Agents read them from where they are; nothing is copied.
- With voice input on (Settings → Voice), the mic left of send records into the composer: hold Ctrl+Shift+M (⌘⇧M) or the mic to talk, or tap to start and stop (Enter puts the text in, Esc throws it away). A row over the input shows the level and the time, and the words come into the input as you speak, the unsure end in grey, for you to edit before sending. Speech is turned into text on your computer by whisper.cpp; the sound is not sent anywhere. The engine is given the words of your work (repository names, branches, changed files, task and Worker ids, names in recent messages, and your own words), and afterwards a quick Claude pass fixes misheard names and underlines each fix: hover one to undo it, or press Ctrl+Z (⌘Z) to undo them all.
- Scrolled up in a conversation, new messages stay below and a round button with their count jumps to the latest.
- When a follow-up needs a change that is still in an open PR, say so ("after that PR is merged, …"). The task waits and starts by itself once the PR is merged.
- At most 3 Workers run at once; change it with "Workers at once" (1 to 8) in Settings → Models. More tasks wait in the sidebar's Queue as "Waiting for a slot 3/3" and start by themselves in the queue's order when one finishes. Change the order by dragging a row, from its ⋯ menu (start next, move to the top, pin, cancel) or with Alt+↑↓, Alt+Shift+↑ and P; pinned tasks go first. A Worker waiting for your answer keeps its slot, and messages to Workers already at work go out right away.
- A decision's notification has buttons when the answer is simple: Allow and Deny for a permission, or a question's two or three short options. A Worker that waits for an answer longer than 10 minutes gives its slot to the queue and still goes on as soon as you answer; change the time, or turn this off with 0, in Settings → Models.
- Click a task in the sidebar's Queue to see why it waits and what starts it: a free slot (with its place in line), a usage limit (with the account and the time it resets), or another task's PR to merge. The card at the top of the Worker view also shows its request and the tasks waiting on it. When the task it waits for failed or was cancelled, the card says in red that this one is cancelled too. Hover over a queue row for the same reason.
- To cancel a task that is still waiting (for a free Worker slot, for a usage limit to reset, or for a merge), use the × on its row in the sidebar's Queue or "Cancel task" in the Worker view; "Clear" on the Queue heading cancels them all. You can also ask in the chat ("clear the queue"). Tasks waiting on it are cancelled too. Its branch is cleaned up unless it holds commits or uncommitted changes, and an open PR is left open.
- The right side collects decisions waiting for you, results (PR links and result files), and answers the Dispatcher gave on your behalf. Correct an auto-answer with the pencil button or by right-clicking it.
- Come back to the window after five minutes or more and the inbox shows "While you were away": how many tasks failed, finished or had their PR merged, how many decisions came in, and the tasks themselves, each a click from its Worker.
- Every decision says why it needs you: which Worker asks to do what for which task, and why it is not decided without you (the always-ask rule and its risk, a path outside the Worker's folders, or what memory could not answer). The sidebar row and the OS notification show the same reason.
- A permission card also has "Allow for this task": the same kind of action (the same command and subcommand in the same shell, or the same tool in the same folder) then goes ahead without asking until the task ends; a line that chains, pipes or redirects commands is asked about each time. What you allowed is listed under the task in the Worker view, where each can be taken back. The actions the app always asks about, such as a force push, a PR merge or a deletion through the GitHub API, are listed in Settings → General and can be switched off one by one; those are asked every time while on, in Bash and PowerShell alike and however the command is wrapped (`git -C`, `cmd /c`, `iex`).
- A new task goes to an idle Worker that already worked on the same repository, preferring one that worked on the same area of the code. A Worker that is busy, has other open work, or whose context is at 60% of the window or more is passed over. A new Worker is created only when none fits, or when you ask for a fresh one.
- The Dispatcher and Workers talk to each other. The Dispatcher can ask a Worker a question or read its conversation, and a Worker can answer, ask for something or report that it is blocked without finishing its task. When an answer, a request or a result comes in, the Dispatcher tells you what it means without waiting for your next message; the chat shows one line per exchange. A Worker that waits for the Dispatcher reads "Waiting for the Dispatcher" and keeps its slot; you can also answer it yourself in its conversation.
- Each result shows what its task cost as an "API-equivalent estimate" (Claude Code's figure at API list prices) with its input, output and cache tokens. Subscription accounts are not billed this amount, and nothing is held back because of it. The Dispatcher's own cost this month is in the menu of the context indicator next to the send button.
- When an answer or a correction holds a fact worth reusing, a "Remember this?" card offers to save it to memory (save, edit, or dismiss). It appears only when the check is confident, at most once per task; turn it off in Settings > Memory. A task that got stuck on the way (CI sent back, worked on again, BLOCKED, a permission denied, a correction) is checked once when it finishes, and the same card may offer one lesson about its repository (at most 3 a day). A Worker may also propose one such lesson with its `suggest_memory` tool; it comes as the same card, within the same limits.
- The Automations tab on the right sets up work that starts by itself: on a schedule (every day at a time, weekdays only, once a week, or every N hours) or on a GitHub event (a PR merged or opened, CI failed, a review requested, an issue labelled), narrowed by repository, branch or label, with a limit a day. When one fires, the Dispatcher gets its text as a message and handles it like a request you typed. You can also ask in the chat ("check for outdated dependencies every weekday at 9"). The pencil on an automation's card changes its text or when it runs; it stays switched on or off as it was. The app must be open; a scheduled one missed while it was closed runs once at the next start.
- Drag the inner edge of either sidebar to change its width; double-click the edge to go back to the default. The widths are kept across restarts, and on a small window the sidebars give way so the middle stays at least 420px wide.
- In the Worker view, select a Worker to see its conversation with the Dispatcher and message it directly. "Done today" and "Archived Workers" in the sidebar filter the Worker list; "All" shows every Worker again.
- A Worker's Summary tab shows its work without the conversation: totals (tasks, PRs, files, spend), then each task with what was asked, how long it took, its full report, its PR and its files.
- Long conversations (the chat and a Worker's) open at their latest messages; scroll up for earlier ones. Long lists (results, auto-answers, archived Workers, a repository's tasks, memory search) end in "Show more".
- Say "plan first" (or ask for a large change) and the Worker plans before touching code. The plan arrives in the decision inbox: approve it, or type what to change.
- Ask to compare ("try this with two models and let me pick") and the task goes to two new Workers on different models, a Claude one and a ChatGPT one when both accounts exist. Neither opens a PR. The inbox shows the two attempts side by side; "Use this one" has that Worker push and open the PR. The other attempt stays on its local branch until you archive its Worker. This uses twice the usage.
- A request that changes several repositories ("rename this API in billing and in the web app") becomes one task per repository, shown together in the inbox as "Across repositories" in the order their PRs should merge. When every PR is ready, "Merge N in order" puts them in the merge queue in that order; when one leaves the queue, the later ones of the bundle leave with it.
- Press Ctrl+K (⌘K on macOS), or the search button in the toolbar, and type to go to a waiting decision, a view, a Worker, a repository or a settings pane. Rows show their own shortcuts. Typing also finds past tasks by id, title, PR number ("#24") or a word of their report, and opens the task's Worker on its Summary tab. From two characters on it also lists what was said that matches, in the chat and in Workers' conversations; a chat message opens the chat at that message.
- Closing the window leaves the app working: Workers, automations and the PR watch go on, and the tray icon opens the window again or quits. Turn this off, or have the app start when you sign in, in Settings → General.
- The app looks for a newer release on GitHub at launch and every six hours. When there is one, the gear shows a dot and Settings has a "Get <version>" link to the release page. Turn the check off in Settings → General. To publish a release: push a `v<version>` tag, then publish the draft release it makes (docs/RELEASING.md).
- In a Worker's conversation, the Changes tab shows what it changed on its branch, committed or not, before a PR exists, as a review: a file list with seen boxes, one card per file with syntax colours, one column or side by side, and big or lock files folded until asked. J/K move between files, V marks one seen, S switches the layout.
- Ctrl+\ (⌘\), or "Open beside", opens a second Worker next to the selected one; F6 or a click switches between them and ✕ closes one. A window under 1100px shows only the selected one.
- The board is the fifth view (Ctrl+5, ⌘5): tasks as cards in five columns, from what waits for you to what ended today. The arrows move between cards and Enter opens one.
- A finished task runs again from its result row: "Run again now" puts it at the back of the queue (with Undo), and its ⋯ menu also has edit and run again, the same on a new Worker, and copying the request.
- The strip's Next button, or Ctrl+I (⌘I; with Shift, back), goes through what waits for you; it and the taskbar show the count.
- A Worker's folder opens in your editor (VS Code, Cursor, IntelliJ IDEA or your own command), a terminal or the file manager from the split button in its header, its sidebar row's menu or Ctrl+O (⌘O). Pick the editor and terminal in Settings → General.
- The ⋯ menu in a Worker's header exports its work: copied as Markdown, saved as a `.md` file, or published as a private claude.ai artifact after a dialog that shows what goes in (conversation, report, diff, screenshots) and what is hidden.
- A result's screenshots sit as thumbnails in two columns, the before and after of one screen side by side. A click opens one over the window; zoom with the wheel, a pinch, +/−, the buttons or a double click, and drag to pan when it is larger than the view.
- The next start brings back the window's size and place, the screen you were on and the drafts you had not sent.
- In the Changes tab, click a line of the diff to comment on it. Comments stay under their lines until you press "Send N comments", which sends them to the Worker as one message with each file, line and comment.
- A Worker's files are saved as a checkpoint before each message it is handed (the newest 20 are kept). "Checkpoints" in the Changes tab lists them; picking one asks, then puts the files back to that point. The branch and its commits are not touched, the state before going back is saved too, and the Worker is told on its next message. Stop a running Worker first.
- Before opening a PR, a Worker has a reviewer on the Dispatcher's (lighter) model check its diff, fixes what holds up, and notes the result in one line of the PR body. Small changes (up to 30 lines in up to 3 files, or docs only) skip it. Turn it off with "Self-review before PR" in Settings → Models.
- Open PRs show whether they are ready to merge: CI, conflicts and review, on the result cards and in the Worker view. When CI fails, the Worker gets the end of the failed GitHub Actions log (or just the link, for other CI) and fixes it on the same branch, up to 3 times per task; after that the decision inbox asks whether to keep going.
- When an open PR conflicts with its base branch, its Worker merges the base in and resolves the conflict on the same branch (no rebase, no force-push), and asks when a conflict needs a decision. When a PR is ready (CI passed or none, no conflicts, no review still asked for), a Merge button appears next to its badges; it asks once, then puts the PR in the merge queue, which merges it the way the repository allows.
- With two or more PRs ready, the sidebar's "PRs in review" heading has "Merge N": it asks once and puts them in the merge queue.
- The merge queue merges one PR at a time, each on the base the one before it left: a PR that is behind its base gets the base merged into its branch, waits for the checks of the new commit, and is merged at that commit. A PR whose checks then fail, that conflicts (its Worker gets the conflict), that needs a review, or that its Worker is working on leaves the queue with the reason, and the next one has its turn. The queue is at the top of the Worker list while it has PRs: each row has a button that takes the PR out, and one that left can be put back once it is ready. It is saved, so it goes on after a restart. PRs a Worker merges itself with `gh` do not go through it.
- In the Repositories view, a setup command (for example `npm ci`) runs in every new worktree. `ROOT_PATH` points at the main checkout, so `cp $env:ROOT_PATH/.env .` (Windows) or `cp "$ROOT_PATH/.env" .` copies local config.
- A repository can also have a run command (for example `npm run dev`). The Worker view then has a Run section: start it in that Worker's worktree to try its change, open the local address it prints, read the end of its output, and stop it. Quitting the app stops what is running. With a base port set for the repository, each Worker's run gets its own `PORT` (the base plus a step per Worker number, the next free one if that is taken), so two Workers can run the same dev server at once; the run also sees `WORKTREE_NAME`, `ROOT_PATH` and `WORKTREE_PATH`.
- A GitHub repository's open issues are listed in the Repositories view. "Assign" hands one to the Dispatcher as a task: the Worker reads the issue and its comments first, and its PR closes the issue.
- With a Jira site set up in Settings → General (address, your email for Jira Cloud, and an API token you create in Jira), the Repositories view lists the open issues assigned to you. "Assign" hands one to the Dispatcher with its description, and the PR title carries the issue key. The app only reads Jira.
- In the Memory view, review and edit preferences, repository notes and past decisions. Each file shows its size against its digest budget: agents are given the newest entries that fit, Workers a short digest of 1,500 characters, and recall favours newer lines. The Dispatcher and Workers can also search past conversations (the chat and every Worker's log) with their `search_history` tool, which returns dated excerpts with their task id. Opening a repository note offers a button to have a Worker open a PR adding it to that repository's CLAUDE.md. When the note holds saved lessons, a second button lets you pick lessons and a name and has a Worker open a PR adding them as a skill (`.claude/skills/<name>/SKILL.md`).
- The Dispatcher and Claude Workers can publish, read, upload and download claude.ai artifacts when you ask: through the claude.ai connectors of your account (such as Claude Docs) and Claude Code's built-in Artifact tools, which the app turns on in its sessions (`CLAUDE_CODE_ARTIFACT=1`; set `CLAUDE_CODE_ARTIFACT=0` before starting the app to keep them off). They need a Claude account signed in with `claude` (a claude.ai login); connectors that ask for a sign-in (Gmail, Drive) are connected in your claude.ai connector settings, not in the app. When one is missing or down, the agent says so and saves files locally instead. Turn them off with "claude.ai artifacts and connectors" in Settings → Memory → Claude Code.

### Telegram

Optional, off by default: talk to the Dispatcher and answer decisions from your phone through a Telegram bot of your own. The app only calls out to `api.telegram.org` (long polling); it opens no port and needs no server.

1. In Telegram, open **@BotFather**, send `/newbot` and pick a name. It gives you a token (`123456:ABC…`). Then send `/setjoingroups`, pick the bot and choose **Disable**, so nobody can add it to a group.
2. In the app, Settings → Notifications → Telegram: turn on **Use** (Telegram chats are not end-to-end encrypted; the warning says so), and paste the token. It is kept encrypted by the operating system (Windows DPAPI, macOS Keychain) and never shown again.
3. Open the bot link the app shows (or send the bot `/start <code>`) from your own Telegram account, and confirm the name that appears in Settings. Only that account is answered; everything from anyone else is ignored.

What goes where:

- **To the phone**: decisions waiting for you (a permission without its command), task results with their summary and PR link, merged or closed PRs, errors, usage past the warning threshold and every account at its limit, automation results (silent, with Turn off), and the Dispatcher's answers to what you wrote from the phone. Each is a card: a state icon and the title in bold, a line of facts (state, Worker, `#T0199` task tag, repository), and the summary in a quote that folds when long; PR and other links are buttons. "Content" sends titles only or titles with summaries. Do-not-disturb hours, the rest of a burst, a review addressed, CI fixed and a closed PR come silently. Under the answers, a second row of buttons: Open on PC, Follow up (a result), Retry (a failed task), Answer here or Ask for changes (opens the reply box), Decisions under a Dispatcher answer; /status has Refresh and Stop, /inbox a button per decision, the hello /status, /inbox and the commands. A task's later news replies to its first message, and a Dispatcher answer to the message that asked.
- **From the phone**: words go to the Dispatcher as a message (a reply to a result goes into its thread); photos and files (up to 20 MB, no programs or shortcuts) go as attached files. Messages sent while the app was off wait for `/run` or `/drop`.
- **Decisions**: a question with two or three short options, and a plan (after its text), come with buttons; a reply in your own words answers a question too. A permission (force push, merge, a command) is only ever answered on the computer. Answered anywhere, the phone's buttons go away.
- **Commands**: `/status` Workers and tasks, `/inbox` decisions waiting, `/stop` stops the Dispatcher's turn, `/lock` turns requests and answers off until you turn them on again on the computer, `/help`.
- From the phone, the Dispatcher may not add repositories, add or remove automations, or put the computer to sleep.

To stop it: **Disconnect** in Settings forgets the account; **Use** off stops everything. If the token leaks, send `/revoke` to @BotFather, then paste the new token. The token works on one computer at a time: a second app on the same bot shows "In use elsewhere".

### Shortcuts

| Key | Action |
|---|---|
| ⌘/Ctrl+K | Command palette: go to a place, find a task or something said |
| ⌘/Ctrl+Shift+Space (anywhere on the computer) | Quick message box; change it in Settings → General |
| ⌘/Ctrl+L | Go to the message field (the app also starts there) |
| ⌘/Ctrl+1–5, or ←/→ on the view tabs | Switch view (5 is the board) |
| ⌘/Ctrl+I, with Shift to go back | Next waiting decision or result |
| ⌘/Ctrl+\ | Open another Worker beside this one; F6 switches between the two |
| ⌘/Ctrl+O | Open the Worker's folder in your editor |
| ⌘/Ctrl+F | Find something said |
| ⌘/Ctrl+Shift+U | Usage popover |
| Ctrl+` | Side terminal |
| ⌘/Ctrl+U | Attach files |
| ⌘/Ctrl+Shift+M (hold, or tap to start and stop) | Voice input, when it is on |
| J/K, V, S in the Changes tab | Next or previous file, mark it seen, one column or side by side |
| Alt(⌥)+↑/↓, Alt(⌥)+Shift+↑, P on a queue row | Move it, move it to the top, pin it |
| ⌘/Ctrl+B, with Alt (⌥) for the right one | Collapse or expand a sidebar (below 1100px the right one opens as a drawer over the chat; Esc closes it) |
| ←/→ on a sidebar's edge (Shift for larger steps, Home/End for the limits) | Narrow or widen that sidebar |
| Mouse back button, Alt+← (⌘[ on macOS) | Back to the previous screen |
| Mouse forward button, Alt+→ (⌘] on macOS) | Forward again |
| ⌘/Ctrl+, | Settings |
| ⌘/Ctrl+Z | Undo clearing a list |
| ⌘/Ctrl+J | Side question, apart from the Dispatcher's context |
| ⌘/Ctrl+/ | List of shortcuts |
| `!` at the start of the chat composer | Run the line in a shell |
| ↑ in an empty composer | Prompts sent from it (the chat, or that Worker): ↑/↓ move, typing narrows, Enter fills the composer, Esc closes |
| / at the start of a line in a composer | Saved prompts (Memos → Prompts), "Save current input", and in the chat /compact and /new: typing narrows, Enter puts it in, Esc closes |
| @ after a space in a composer | Repositories, files, PRs, tasks and Workers: typing narrows, Enter or Tab adds a chip over the text that goes with the message; Backspace at the start of the text chooses the last chip, again removes it |
| ↑/↓, Enter, D, T, 1–9 on a decision card | Move between cards, allow, deny, allow for the task, pick an answer |
| Tab, in the quick message box | Finish an `@repository` name |
| ↑ / ↓, in the quick message box | Lines sent before |
| Enter | Send |
| Shift+Enter | New line |

## Development

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run e2e
npm start
```

Use Node.js 24, as CI does.

`npm test` runs the unit tests of the rules in `src/shared`. `npm run e2e` starts the built app on an empty profile with fake agents and a stand-in for `gh`, and drives its window through whole flows (`test/e2e/*.e2e.mjs`, one file per area); it uses no account and no network. `npm run e2e:visual` (Windows) compares the main screens in both themes with the pictures in `test/e2e/visual/`; `npm run e2e:visual:update` writes them again after a change meant to change the look. `npm run readme:shots` draws this README's pictures in `docs/images/` again.

Build output goes to `dist/`, installers to `release/`.

- `npm run dist:win` builds the Windows installer.
- `npm run dist:mac` builds the macOS dmg (on a Mac).
- To keep settings and data in another folder, set `OMA_DATA_DIR=<folder>`. Its `settings.json` holds `home`.
- The saved state is in `<home>/data`: `state.json` holds what is live, and chat that left it and tasks that ended are in `chat.jsonl` and `tasks-done.jsonl`, one record a line, only appended to. All three are copied to `data/backups` once a day and kept for a week.
- A build older than that layout (0.7.0 and before) opens such a folder read-only. To go back to one, close the app and start it once with `--state-v1`: it writes everything into one `state.json` again, keeps the files it was put together from beside it, and quits.
- To run without accounts or usage, set `OMA_FAKE_AGENT=1`: every agent follows the `@fake` lines of the message it gets (see `src/shared/fakeScript.ts`), asking for permissions and reporting results through the app's real paths. The toolbar shows "Fake agents".

### Layout

| Path | What it does |
|---|---|
| `src/main/index.ts` | Start-up, the window, the state push and the wiring |
| `src/main/ipc/` | The channels the window calls, one file per area, each with one register function |
| `src/main/agents/session.ts` | One Claude Code session: account failover, compaction (80% of a 250K window, before a Worker's next task from 60K, and by Claude Code mid-turn), usage reading |
| `src/main/agents/dispatcher.ts` | The Dispatcher session, its task-board MCP tools, and the turns Worker news starts |
| `src/main/agents/workers.ts` | The Workers' state and sessions, and the methods the rest of the app calls |
| `src/main/agents/workers/` | What Workers do, one file per area: permissions, questions to and from the Dispatcher, plans and steps, results, the queue and slots, messages, cancelling, archiving |
| `src/main/agents/workerText.ts`, `workerPrompt.ts`, `workerTools.ts` | What Workers are told in fixed words, their standing instructions and report format, and the app's own tools they can call |
| `src/main/agents/advisor.ts` | Decides whether a Worker's question can be answered from memory |
| `src/main/agents/memorySuggest.ts` | Offers to remember reusable facts from decision answers and corrections |
| `src/main/agents/permissions.ts` | Actions that always ask |
| `src/shared/shellWords.ts` | Reads a Bash or PowerShell line into its commands, for the rules above and "Allow for this task" |
| `src/main/accounts.ts` | Account pool, usage, assignment |
| `src/main/prmonitor.ts` | PR status, cleanup after merge, review comments, failed CI |
| `src/main/prchecks.ts` | Merge readiness from PR checks, which CI failures to hand back, log tails |
| `src/main/attachments.ts` | Paths of files dropped into messages |
| `src/main/memory.ts` | Markdown memory with git history |
| `src/shared/stateSplit.ts`, `src/main/stateFiles.ts` | Where the saved state lives: what leaves `state.json` for `chat.jsonl` and `tasks-done.jsonl`, how the three read back as one state, and the way back to one file |
| `src/shared/i18n.ts`, `src/shared/i18n/` | English and Korean UI text, by area |
| `src/shared/askWhy.ts` | Why each decision needs the user, for its card, sidebar row and notification |
| `src/shared/routing.ts` | Which idle Worker takes a new task, or whether to create one |
| `src/main/voice/`, `src/shared/voice*.ts`, `scripts/build-whisper.mjs` | Voice input: the whisper.cpp server and its model download, the vocabulary, the Claude pass that fixes names, and the build of `whisper-server` |
| `src/renderer/app.ts` | The window's entry: draws every screen, what each control does, start-up |
| `src/renderer/ui/` | One module per screen or part (`sidebar`, `chat`, `workers`, `board`, `repos`, `memory`, `settings`, `palette`, `voice`, `terminal`, `shotview`, `diffView`), plus `core` (shared state and helpers), `controls` and `history` |
| `test/e2e/` | End-to-end flows: the built app with fake agents and a stand-in for `gh` |
| `src/main/agents/selfReview.ts` | Self-review before a PR: the task-message rule, skip limits, reviewer subagent |
| `resources/plugin/` | Skills every Worker gets: token-saving habits and the self-review step |
