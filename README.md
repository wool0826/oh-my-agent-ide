# Oh My Agent IDE

A desktop app where one Dispatcher hands your requests to Claude Code (and Codex) Worker agents and shows you only the decisions that need you and the results. Electron and the Claude Agent SDK; Windows and macOS; English and Korean UI.

![The main window: decisions and running Workers in the sidebar, the Dispatcher chat with result cards, usage rings in the toolbar, the Inbox on the right](docs/images/main-screen.webp)

| | |
|---|---|
| ![Two Workers side by side, each with its conversation and composer](docs/images/workers-side-by-side.webp) Workers side by side | ![The task board: columns from waiting on you to done today](docs/images/task-board.webp) Task board |
| ![A result card with a before and an after screenshot and a PR chip](docs/images/result-shots.webp) Result card | ![The usage popover: each account's 5-hour and 7-day windows and when each resets](docs/images/usage.webp) Usage per account |

## Features

- **Dispatcher and Workers**: requests become tasks for up to 3 Workers at once (1–8), queued, routed to a Worker that knows the repository, one task per repository for cross-repository changes.
- **Decision tray**: permissions, plans and questions rise over the chat's composer with the reason each needs you; "Allow for this task"; always-ask rules for risky actions.
- **PRs**: self-review before a PR, CI and conflict fixes on the same branch, a merge queue that merges one PR at a time.
- **Review**: Changes tab with line comments and checkpoints, before/after screenshots on result cards, a task board, Workers side by side.
- **Accounts and usage**: up to 4 accounts (Claude, and one ChatGPT through Codex), usage rings with reset times and forecasts.
- **Memory**: Markdown memory in git with optional remote sync, search of past conversations, "Remember this?" suggestions.
- **Tools**: `!` shell lines, a side terminal, side questions, a quick message box, voice input on your computer (whisper.cpp), automations on schedules and GitHub events, work repeated in rounds up to your limits (ask in the chat), GitHub and Jira issues.
- **Bots**: standing jobs on a repository (CI watch, PR review, release, issue triage) with their own memory file, fired by schedules and GitHub events, handing code work to Workers; a Bot Home per bot. A bot builder Worker can write a bot a script that watches on its own timer, approved on a card before it runs; its Runs and Script tabs show each run's change and the script's versions, secrets and rollback.
- **Telegram**: optional bot for results and decisions on your phone.

All features: [docs/features.md](docs/features.md).

## Requirements

- Windows, or macOS on Apple silicon
- `git`, and the GitHub CLI (`gh`) signed in
- A Claude account token from `claude setup-token`, or the Codex CLI signed in for ChatGPT
- Node.js 24 to build from source

## Install

Download the installer from [Releases](https://github.com/wool0826/oh-my-agent-ide/releases/latest) (1.0.0 is the latest): `OhMyAgentIDE-Setup-<version>.exe` for Windows, `OhMyAgentIDE-<version>-arm64.dmg` for macOS. The installers are unsigned:

- Windows: SmartScreen → "More info → Run anyway".
- macOS: System Settings → Privacy & Security → Open Anyway, or `xattr -dr com.apple.quarantine "/Applications/Oh My Agent IDE.app"`.

## Build and test

```bash
npm install
npm start           # run from source
npm run typecheck
npm run lint
npm test            # unit tests
npm run e2e         # the built app with fake agents, no account or network
npm run dist:win    # Windows installer in release/
npm run dist:mac    # macOS dmg (on a Mac)
```

`OMA_FAKE_AGENT=1` runs without accounts.

## Docs

- [Features](docs/features.md): settings, every feature, all screenshots
- [Shortcuts](docs/shortcuts.md)
- [Telegram](docs/telegram.md)
- [Development](docs/development.md): checks, data folder, code layout
- [Releasing](docs/RELEASING.md)
- [Real-use checklist](docs/REAL-USE-CHECKLIST.md)
- [Design system](docs/design-system/README.md)
- [Decisions](docs/decisions/README.md)
