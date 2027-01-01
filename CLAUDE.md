# Oh My Agent IDE — rules for agents

Electron app: `src/main` (main process, agents, git, IPC), `src/renderer` (window UI), `src/shared` (code both sides use).
Product and user docs are in `README.md`; past choices are in `docs/decisions/`.

## Where rules live

- Put every rule (what to show, when to retry, how to merge, what a string means) in a pure module in `src/shared/`:
  no Electron, DOM or file system in it. Main and renderer only call it and wire up the result.
- Each shared module is covered by a unit test in `test/`, usually `test/<name>.test.ts`. A new rule gets its
  test in the same PR.

## Checks

Before you commit, run `typecheck`, `lint` and the unit tests and e2e files of what you changed. The full `npm test`, the
build and the e2e files a change calls for run once in the app's merge queue, on the PR with the latest `main` taken in
(T-0880). There is no CI on GitHub (T-0438): a PR has no checks to wait for. Run everything yourself only for work that
does not go through the queue, or when the change needs a check the queue does not run (`npm run e2e` in full).

```bash
npm run typecheck   # tsc -p .
npm run lint        # ESLint (eslint.config.mjs): bugs, not style; disable a line only with `-- reason`
npm test            # unit tests in test/*.test.ts, including test/cssTokens.test.ts
npm run e2e         # builds, then drives the real window with fake agents (no account or network)
```

`npm run e2e` cuts the files into parts of about the same time and runs several at once (twelve on a 16-thread PC, fewer
while it is busy, and no new one while an `npm test` runs; about 3½ minutes); it shares that number with the e2e runs of other Workers on the same PC. One file or area: `node test/e2e/run.mjs chat mergeQueue` (after
`node build.mjs`). One at a time, as before: `npm run e2e -- --jobs 1`.

The app's merge queue runs `npm run e2e:affected` on what would merge, after the tests and the build: the e2e files
of what the PR changed, by the rules in `test/e2e/areas.mjs` (`npm run e2e:affected -- --list` names them). A failing
flow comes back to you like a failing test. A new e2e file gets its
line in `areas.mjs` (`npm test` fails until it has one). The queue's run goes first (T-0699): while it has files left
to start, your own e2e run starts no new file and says that it waits; do not stop it or start it again for that.

`npm test` gives each test file 120 s (`test/hang.mjs`): one that does not end is named, ended with the processes it
started, and counts as failed. Find what keeps it alive (its last output says); do not raise the limit.

Run one unit test:
`npx esbuild test/<name>.test.ts --bundle --platform=node --format=esm --outfile=dist/test/<name>.test.mjs && node --test --import ./test/setup.mjs dist/test/<name>.test.mjs`
(add `--alias:electron=./test/stubs/electron.ts` when the code imports `electron`).

## Design

The spec, tokens and component gallery are in `docs/design-system/` (start with its `README.md`).

- **Tokens only.** Colours, font sizes, radii and spacing in `src/renderer/styles/*.css` are `var(--…)` from
  `src/renderer/tokens.css`. `test/cssTokens.test.ts` fails on literals; it allows 0, 1px hairlines, em/%, numbers
  inside `var()` fallbacks and `calc()`/`min()`/`max()`/`clamp()`, and a short explicit allow-list. Add a token to `tokens.css` only when none fits, for both themes.
- **Dark is the default theme**; light must work too. Check both.
- **Selection is a ring, never a fill**: a selected row or card gets a 2px accent ring, no tint under its text. Navigation and segments (settings nav, `.seg` but `.seg-ring`) keep their fill.
- **No explanatory help sentences in the UI.** Labels, titles and tooltips are enough. No native `select`,
  `datalist` or `range` looks: use the custom controls already in the app.
- **Check narrow windows.** Before you call a UI change done, look at it at a narrow width (about 900px) and make
  sure nothing overflows, clips or scrolls sideways.

## Tests

- **No fixed sleeps** to wait for the app. Wait for a condition with the harness helpers in `test/e2e/harness.mjs`:
  `app.until(js, 'what it waits for')`, `app.reconnect(ready)`, `app.drag(selector, dx, { ready })`. Give `until` a
  readable second argument; it is the failure message. For files or a stand-in outside the page, use
  `waitFor(check, what)`. `npm run lint` fails on a fixed sleep in an e2e flow outside the harness.
- **E2e flows live in one file per area**, `test/e2e/<area>.e2e.mjs`: add a flow to its area's file, or start a new
  file for a new area. Write each with `flow(name, opts, fn)` from the harness; a failed one keeps a screenshot, the
  page and the logs under `test-results/e2e/`. `npm run e2e` (`test/e2e/run.mjs`) finds files by pattern.
  Each file must stand alone: files run side by side, each flow on its own profile and port, so a flow never
  relies on another file's leftovers or on a fixed port or temp path. The flows of one file run in parts
  side by side too (T-0896), so nor does a flow rely on the one above it: a stand-in server of the file counts from where
  the flow began, and `node test/e2e/run.mjs --reverse <area>` runs the flows last to first.
- **One app, many flows.** The flows of a part use one Electron process one after the other (T-0897): between two,
  `test/e2e/sharedApp.cjs` ends all the app made and loads `dist/main.mjs` again on the next profile. A flow that ends or
  restarts the app (`app.restart()`, `app.once()`) says `{ own: true }`; the harness throws without it. When the app begins to
  use something of Electron's that outlives its windows, end it there too. `OMA_E2E_SHARE=0` gives every flow its own process.
- **Wait for a motion to end before you measure.** On Windows the test window draws every frame (T-0896): a card, a menu or
  a panel that was just opened is still moving. Wait until its `getAnimations()` is empty, then read its box.
- Unit tests use `node:test` and `node:assert/strict`, one behaviour per `test(...)`, named `'<area>: what it does'`.
- **Temp folders.** Make them with `os.tmpdir()`: in a test run that is the run's own folder, which is removed at its end
  (`test/ownTemp.mjs`, T-0788). No clean-up in the test itself.
- **Before pictures.** For the default branch's look, add a worktree of `origin/main` outside the repository, build it
  there (`node build.mjs`, with `node_modules` linked or installed) and only then run a flow from it. The harness
  refuses to start a checkout with no `dist/main.mjs`, and an e2e launch never shows an error box: its text goes to
  the launch's `electron.log`.
- **Screen pictures.** `test/e2e/visual.e2e.mjs` compares the main screens in both themes with `test/e2e/visual/*.png`
  (Windows only; the app's merge queue also runs it before it merges a PR that touches the UI). When a change is meant
  to change how one of those screens looks (a token, a component, a string on it), run `npm run e2e:visual:update` in
  the same PR, look at each changed picture, and commit them. A failure you did not mean is a regression: its expected, actual and diff pictures are in `test-results/visual/`.

## Where things go

- **i18n.** Every user-visible string is a key in one area file under `src/shared/i18n/`, added to both its `en` and
  its `ko`, next to the keys of the same group (not at the end of the file). Pick the area where the string shows:
  `sidebar`, `chat` (with decisions, permission prompts and chat events), `inspector`, `workers`, `repos` (the
  repository view and its panels: summary, plans, checkpoints, merge queue, preflight, run), `memory`, `settings`, `monitor` (the resource chip, its popover and the Monitor view);
  words and messages used on several screens go in `common`. A key lives in one area only (`npm test` catches a
  duplicate, `tsc` does not). Call it with `tr(...)` from `src/shared/i18n.ts`.
- **Settings.** A setting is one row in `src/shared/settingsTable.ts` (type, default, clean-up; T-0640). The defaults,
  the clean-up of a stored file and `SettingsView` come from it; nothing in `src/main/settings.ts` lists settings.
  Its `row` there (control, id, section, label; `src/shared/settingsRow.ts`, T-0639) draws it on the Settings screen and
  reads it back, so a new setting needs its table row, its label texts and its line in `src/shared/settingsAccess.ts`
  only: whether the Dispatcher may change it (`now`, on a `card`, or not at all: `window`; T-0881). The markup is in
  `src/renderer/ui/settingsRows.ts`; a pane adds by hand only what is special (`sectionRows(section, st, { key: … })`).
  Settings are saved through `src/main/settingsSave.ts`, which also does what follows from a change.
  In the window, what is being saved wins over an older state that arrives meanwhile (`src/shared/settingsSaves.ts`, T-0898).
- **IPC.** A channel the window calls goes into its area file under `src/main/ipc/` (chat, decisions, workers, repos,
  memory, settings, tools, app; e2e hooks in `e2e.ts`) through `handle()`; `src/main/index.ts` only wires them up.
- **Workers.** `src/main/agents/workers.ts` holds the Workers' state, their sessions and the public methods; what they
  do goes into its area file under `src/main/agents/workers/` (permissions, questions, plans, results, queue, messages,
  cancel, archive) as a function that takes the manager first and calls public methods back through it.
- **Dispatcher.** `src/main/agents/dispatcher.ts` holds the Dispatcher's state and its public methods; what it does
  goes into its role file under `src/main/agents/dispatcher/` (prompt, session, turns, news, cards, tasks, lines;
  T-0588) as a function that takes the Dispatcher first and calls back through its methods, never by importing
  `dispatcher.ts` for more than its type (`npm test` checks). Its tools are in `src/main/agents/board/` by group, listed
  by `board/list.ts` in the order of `board/order.ts`. A tool that changes something of the user's calls the function the
  window's IPC calls, and asks `needsWord` (`board/word.ts`) first. A command to keep, a removal or a guarded value is
  posted with `askChange` and put in place by the user's own press only (`src/shared/changeCard.ts`, `src/main/changeCard.ts`;
  T-0881). Permissions, Away, sign-ins and secrets get no tool.
- **Loops.** Work repeated in rounds (T-0686) is an automation with a `loop`: what it does next, its limits and what the
  Dispatcher is told are in `src/shared/loops.ts`, carried out by `src/main/loops.ts`; its tools are in `agents/board/loops.ts`.
  A task's `loop` says which round it belongs to. The window reads `state.loops` (`LoopView`):
  its sidebar card and rail icon follow `src/shared/loopCard.ts`, the start card `src/shared/loopStart.ts` (T-0687). Only the
  user's press on that card starts a loop. How the Today view splits them by day and round is in
  `src/shared/todayLoops.ts` (T-0770), its cards in `ui/todayLoops.ts`.
- **Window.** `src/renderer/app.ts` is start-up and wiring only (T-0587); nothing imports it. What a control does
  (`data-action`) is a `case` in its view's file under `src/renderer/actions/` (frame, chat, dock, inspector, files,
  decisions, workers, loops, bots, repos, memory, skillSuggest, settings, today, monitor): one owner per action, and the handler's
  `default: pass();` stays, before any `await` (`npm test` checks both). A new file there gets its handler in
  `setHandlers` of `app.ts` and its line in `ACTIONS` of `test/e2e/areas.mjs`. What draws a screen is in
  `src/renderer/ui/`; the window's own listeners are there too (`events`, `keys`, `ctxmenu`), registered in `init()`.
- **Chat parts.** The card of a request with its tasks and their scopes is `src/renderer/ui/handouts.ts` (T-0695). Which
  request a task is of is in `src/shared/requests.ts` (what a turn is about: `requestTurn.ts`), where its card stands and what
  is news in `requestCards.ts`, the words and fold of its rows in `requestRow.ts`; `ui/cardHold.ts` keeps it in place while the
  user is at it. A Worker named in an answer is `ui/workerRef.ts`, a list with titles `src/shared/titledList.ts` (T-0688), a result card's file previews
  `ui/resultPreview.ts` (T-0689; which files, in `src/shared/resultPreview.ts`), the line of a merge, a start or an answered
  decision `ui/taskLine.ts` (T-0694); `ui/chat.ts` only calls them. What the window calls a task, what got better, its state
  and 배포 전 come from `src/shared/taskLine.ts`, never from `task.title` in a list or a card; which events the chat leaves out
  is in `src/shared/chatRecords.ts` (they stay in the history), an answer in words in `src/shared/decisionLine.ts`. A message's
  markup holds no live state: a state is painted on what is drawn, so a progress step does not make messages again.
  What the window asks for a preview goes through a `PreviewFeed` (`ui/previewFeed.ts`), the Files tab's and the cards';
  a file that keeps secrets (`src/shared/secretFiles.ts`) never gets one.
  The reply buttons under a Dispatcher message (T-0871) are `ui/suggested.ts`; which are open is `src/shared/suggestedReplies.ts`.
- **Runs with "!".** `src/main/shell.ts` runs them, their input on a pseudo terminal of the PTY host and their output on pipes
  (T-0870). How they are started, when one asks, its keys and what is never shown are in `src/shared/shellInput.ts`, output
  a program draws over in `src/shared/runScreen.ts`, the card's field in `ui/runInput.ts`.
- **Popups and dialogs.** A new popup registers itself with `addLayer` (`src/renderer/ui/close.ts`) in its own file, so
  Escape, Ctrl/Cmd+W, Back and Forward know it; a dialog opens with `openDlg` and closes with `closeDlg`
  (`src/renderer/ui/popup.ts`). There is no list to edit (T-0636). A popup on a button, a field or a swatch is an
  `anchoredPop` from the same file (T-0637): it registers the layer, places the popup, closes it and gives the focus back.
- **Input parts.** One copy of each (T-0638): a segmented control is `segHtml` (`src/shared/segments.ts`; a form's field
  `segc`, `src/renderer/ui/segments.ts`), a key of an input method (Korean) is `imeKey` (`src/shared/ime.ts`; `npm test`
  finds a check of the event itself), a thread that follows its end is `following` (`src/shared/trayRoom.ts`), a field's
  height and send button are in `ui/field.ts`, a drag is `dragFrom` (`ui/drag.ts`), a view's header and empty state are in
  `ui/viewParts.ts`.
- **Memory.** The user's memory is core files (`preferences.md`, `repos/<repo>.md`), which prompts hold, and topic files
  below them, which an index line names and `recall` opens (T-0670). Which file an entry goes to and the index are in
  `src/shared/memoryTopics.ts`, what each reader's prompt gets in `memoryBudget.ts`, finding and changing an entry in
  `memoryEdit.ts`. The index is made from the files each time and never stored. A change goes to a running Dispatcher
  session as "[Memory updated]" (`memoryNews.ts`), never as a new session. Only `src/main/memory.ts` saves entries.
- **Merge queue checks.** What the queue runs and what that leaves to the Worker is `src/shared/workerChecks.ts` (T-0880): every
  text that tells a Worker what to run comes from it. When a pass stands for a later run of the same content (tree, base,
  packages, Node.js, commands) is in `src/shared/checkReuse.ts`, kept by `src/main/checkReuse.ts`.
- **CPU cores.** The processors for the Workers and the queue's checks (T-0961): rules in `src/shared/cpuLimit.ts`. A process
  that must keep to them is told to `resources.track(pid, owner, true)`, a command of the queue runs through `runCheck` and a
  time limit through `checkMs` (`src/main/cpuLimit.ts`).
- **Skills for repeated requests.** Which of the user's messages count, when they look like one kind of work, what the
  helper model is asked and what becomes a "Save as a skill?" card are in `src/shared/skillSuggest.ts` (T-0875);
  `src/main/agents/skillSuggest.ts` checks a sent message and writes the skill, `ui/skillSuggest.ts` draws the card and the draft.
- **Temporary files of tasks.** What counts as temporary in a Worker's workspace, when it goes and what always stays is in
  `src/shared/workTemp.ts`, the background clean-up in `src/main/workTemp.ts` (T-0788).
- **UI values.** What the user can change of the look by number or colour (T-0760) is a row of `src/shared/uiValues.ts`;
  `src/main/uiValues.ts` saves and sends it, `ui/values.ts` puts it on a page, `ui/uiValues.ts` is the editor. Its example is
  `src/renderer/example.ts`: the app's page and draw functions with the state in `example/sample.ts`.
- **CSS.** The stylesheet is one file per screen area in `src/renderer/styles/` (`chat.css`, `sidebar.css`,
  `board.css`, …; T-0586). `index.css` there names them in load order, which is the cascade; the build joins them in
  that order into `dist/renderer/styles.css`. Add rules to the area's file next to the group for the same component
  (each group starts with a `/* … */` comment), not at the end of the file and not to `features.css` or
  `refinements.css` (older rules of several areas, kept for their place in the order). A rule that must win over a
  later file goes there with a comment saying why. A new file gets its line in `index.css` (the build fails without
  it) and, for a screen's own file, in `SHEETS` of `test/e2e/areas.mjs`. New tokens go into the matching section of
  `tokens.css`.

## Decisions

Record every choice the user did not make themselves in the same PR, in a file of the task's own:
`docs/decisions/T-xxxx-<slug>.md` (rules in `docs/decisions/README.md`). Never add to another task's file or to
`docs/DECISIONS.md`, so parallel PRs do not conflict.

- Start it with `# T-xxxx: <topic>`, then a numbered list: `1. **One-line rule in bold.**`
- Below each, short bullets: what was chosen, why this way, and what was rejected. Refer to an earlier decision by
  task id or, for the numbered ones (`docs/decisions/NNNN-*.md`), by number when it changes or follows one
  (`follows T-0325`, `follows 195`).

## Commits and PRs

- One branch per task (`agent/t-xxxx`) and a PR to `main`; nothing is pushed to `main` directly.
- Commit subjects in English, imperative, one line. PR title and body in English: what changed and which checks ran.
