# Development

Back to the [README](../README.md).

## Checks

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run e2e
npm start
```

Use Node.js 24.

`npm test` runs the unit tests of the rules in `src/shared`. `npm run e2e` starts the built app on an empty profile with fake agents and a stand-in for `gh`, and drives its window through whole flows (`test/e2e/*.e2e.mjs`, one file per area); it uses no account and no network. It cuts the files into parts of about the same time, by what each flow took on this PC before, and runs several of them at the same time (`test/e2e/run.mjs`: three quarters of the machine's threads, twelve at most, fewer while the PC is busy with other work, shared with other runs on the same PC); `npm run e2e -- --jobs 1` runs them one at a time, and `node test/e2e/run.mjs chat` runs one file. The flows of a part use one app one after the other, made as new for each (`test/e2e/sharedApp.cjs`); `OMA_E2E_SHARE=0` gives each its own, and `--reverse` runs them last to first. `npm run e2e:affected` runs only the e2e files of what changed since `origin/main` (`test/e2e/areas.mjs`); the app's merge queue runs it on what would merge, after `typecheck`, `lint`, `npm test` and the build, so before a PR run only `typecheck`, `lint` and the tests of what you changed. It runs on e2e slots of its own, and the Workers' runs start no new file until it has started all of its files; a run of the queue that was cut off is carried on with the files that did not pass yet. `npm run e2e:visual` (Windows) compares the main screens in both themes with the pictures in `test/e2e/visual/`; `npm run e2e:visual:update` writes them again after a change meant to change the look. `npm run readme:shots` draws the pictures in `docs/images/` again.

## Build and data

Build output goes to `dist/`, installers to `release/`.

- `npm run dist:win` builds the Windows installer.
- `npm run dist:mac` builds the macOS dmg (on a Mac).
- To keep settings and data in another folder, set `OMA_DATA_DIR=<folder>`. Its `settings.json` holds `home`.
- The saved state is in `<home>/data`: `state.json` holds what is live, and chat that left it and tasks that ended are in `chat.jsonl` and `tasks-done.jsonl`, one record a line, only appended to. All three are copied to `data/backups` once a day and kept for a week.
- A build older than that layout (0.7.0 and before) opens such a folder read-only. To go back to one, close the app and start it once with `--state-v1`: it writes everything into one `state.json` again, keeps the files it was put together from beside it, and quits.
- To run without accounts or usage, set `OMA_FAKE_AGENT=1`: every agent follows the `@fake` lines of the message it gets (see `src/shared/fakeScript.ts`), asking for permissions and reporting results through the app's real paths. The toolbar shows "Fake agents".

## Layout

| Path | What it does |
|---|---|
| `src/main/index.ts` | Start-up, the window, the state push and the wiring |
| `src/main/ipc/` | The channels the window calls, one file per area, each with one register function |
| `src/main/agents/session.ts` | One Claude Code session: account failover, compaction (the Dispatcher at 80% of a 250K window; a Worker before its next task from 100K, and mid-task only by Claude Code past the size picked in Settings (175K by default, `src/shared/context.ts`), with the task's record given back), usage reading |
| `src/main/agents/dispatcher.ts` | The Dispatcher's state and the methods the rest of the app calls: a message, a card answer, stop, compact, clear |
| `src/main/agents/dispatcher/` | What the Dispatcher does, one file per role: `prompt` (its system prompt), `session` (which agent runs it, when a new one starts, what it reports), `turns` (what goes into a turn, what a usage limit or a bot's turn holds back), `news` (turns Worker news starts and their limits), `cards` (decision cards and notes to the user), `tasks` (`createTask`, revert), `lines` (what the board tools say of Workers and tasks) |
| `src/main/agents/board/` | The Dispatcher's task-board tools, one file per group; `list.ts` gathers them in the order of `order.ts` |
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
| `src/main/memory.ts`, `memoryFiles.ts`, `memoryMove.ts`, `memorySync.ts` | Markdown memory with git history: saving and searching, the files on disk, the one-time move into topic files, the sync with a remote |
| `src/shared/memoryTopics.ts`, `memoryBudget.ts`, `memoryNews.ts` | Which file a memory entry goes to and the index of the files; what each prompt gets of them; what a running Dispatcher session is told of a change |
| `src/main/agents/recall.ts` | The `recall` tool of every agent: opens memory files, searches memory |
| `src/shared/stateSplit.ts`, `src/main/stateFiles.ts` | Where the saved state lives: what leaves `state.json` for `chat.jsonl` and `tasks-done.jsonl`, how the three read back as one state, and the way back to one file |
| `src/shared/i18n.ts`, `src/shared/i18n/` | English and Korean UI text, by area |
| `src/shared/askWhy.ts` | Why each decision needs the user, for its card, sidebar row and notification |
| `src/shared/routing.ts` | Which idle Worker takes a new task, or whether to create one |
| `src/main/voice/`, `src/shared/voice*.ts`, `scripts/build-whisper.mjs`, `scripts/whisper-files.mjs`, `scripts/after-pack.mjs` | Voice input: the whisper.cpp server, its state and its model download, the vocabulary, the Claude pass that fixes names, and the build of `whisper-server` (packaging fails without it) |
| `src/renderer/app.ts` | The window's entry: start-up and wiring only (listeners, IPC subscriptions, timers, the first state) |
| `src/renderer/actions/`, `src/shared/actions.ts` | What each control does (`data-action`), one module per view (`frame`, `chat`, `dock`, `inspector`, `files`, `decisions`, `workers`, `bots`, `repos`, `memory`, `settings`, `today`, `monitor`); an action has one owner and a module passes on the rest |
| `src/renderer/ui/` | One module per screen or part (`sidebar`, `chat`, `workers`, `board`, `repos`, `memory`, `settings`, `palette`, `voice`, `terminal`, `shotview`, `diffView`), plus `core` (shared state and helpers), `controls` and `history`, and the window-wide parts: `act` (a press to its view's actions), `events`, `keys`, `ctxmenu`, `usagePop` (the listeners), `draw` (`setView`, `renderAll`), `close` (Escape and Ctrl+W), `goto`, `composer` (drafts, attachments, sending), `session` |
| `test/e2e/` | End-to-end flows: the built app with fake agents and a stand-in for `gh` |
| `src/main/agents/selfReview.ts` | Self-review before a PR: the task-message rule, skip limits, reviewer subagent |
| `resources/plugin/` | Skills every Worker gets: token-saving habits and the self-review step |
