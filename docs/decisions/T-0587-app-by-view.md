# T-0587: The window's entry split by view

1. **`src/renderer/app.ts` is start-up and wiring only; nothing imports it.**
   - It keeps `init()` whole: the listeners, the IPC subscriptions, the timers and the first `state:full`, in the
     order they had, and `gotState` (what a state update draws). 2,398 lines became 335.
   - A listener whose body was long is a named function of a `ui/` module, registered at the same place in `init()`:
     `windowClick`, `windowChange`, `windowInput` (`ui/events.ts`), `windowKeys` (`ui/keys.ts`), `windowMenu`
     (`ui/ctxmenu.ts`), `bindUsagePop()` (`ui/usagePop.ts`), `sendChat` and `sendWs` (`ui/composer.ts`).
   - Why: the order of registration is behaviour (capture listeners, which handler sees a key first), so it stays in
     one place that reads top to bottom. `ui/history.ts`, `palette.ts`, `split.ts` and `voice.ts` imported `app.ts`
     back (a cycle through the entry); they now import the module that owns what they call.
   - Rejected: a `bind…()` per module that registers its own listeners (the order would be spread over ten files).

2. **What a control does is a `case` in its view's module under `src/renderer/actions/`.**
   - Thirteen modules from the one `switch` of 328 cases: `frame` (views, panels, away, palette, find, confirm),
     `chat`, `dock` (side question, terminal), `inspector` (right sidebar: inbox results, memos, scripts, bookmarks),
     `files`, `decisions`, `workers`, `bots`, `repos`, `memory`, `settings`, `today`, `monitor`. The helpers only one
     of them uses moved with it (`pick`, `clearOne`, `answerCustom`, `openAutoEdit`, `askMerge`, `openInViewer`).
   - The case lines are the old ones, untouched; an action went to the view that shows its control, not by its
     prefix (`res-menu` is the inspector's, `res-pop` the monitor's).
   - Rejected: one module per `ui/` file (about ninety; many actions touch three), and a table of `name → function`
     (it would rewrite every case, and fall-through cases and `break` in the middle do not fit a table).

3. **A module takes its actions or passes: `default: pass();`, before any `await`.**
   - `act()` (`ui/act.ts`) keeps its first lines (the sidebar that opens, the `tg-`, `voice-`, `acc-ollama-` and
     `msc-` prefixes) and hands the rest to `handOver` (`src/shared/actions.ts`): the handlers are asked in order in
     the same call, and the first that does not pass has it.
   - Why in the same call: a case runs up to its first `await` while the event is still being handled
     (`preventDefault`, the focus, a pop-up that must open on the press). A handler that awaited before answering
     would start every action a step late.
   - An action has one owner, so the order of the handlers decides nothing; `test/actions.test.ts` reads the modules
     and fails on a name in two of them, on a module without the passing default, and on one `app.ts` does not ask.
   - Rejected: a map from action name to module built at start-up (a second list to keep beside the cases).

4. **The window-wide helpers each have one owner in `src/renderer/ui/`.**
   - `draw.ts` (`setView`, `renderAll`, `onBoard`), `close.ts` (Escape's layers and Ctrl+W), `goto.ts` (opening a
     Worker, a result, a task, the next waiting decision), `ctxmenu.ts` (the context menus and their state),
     `composer.ts` (drafts per conversation, attachments, drop, sending), `session.ts` (what is open, kept over a
     restart), `events.ts`, `keys.ts`, `usagePop.ts`, `act.ts`.
   - State moved with its only writer: `wsDrafts` to `composer.ts`, the open menu (`ctx`) to `ctxmenu.ts`. Nothing
     is copied.
   - Follows 0138 (modules by screen under `ui/`, importing each other freely).

5. **The merge queue's map names the new modules: a view's actions run that view's flows.**
   - `ACTIONS` and `WINDOW` in `test/e2e/areas.mjs`, beside `SHEETS` (T-0586): `actions/today.ts` runs `today`,
     `actions/repos.ts` runs `prs`, `mergeQueue`, `afterMerge` and `skills`, and so on; the window-wide modules run
     what drives them (`keys`: `access`, `layout`, `popups`, `search`). All of them also run `render` and the smoke
     files, which is what `app.ts` ran when it held everything, so no change runs less than before.
   - `app.ts` itself stays on `render` and the smoke files.
   - Follows T-0570 and T-0584.

6. **Code was moved by a script and compared line by line; comments that named `app.ts` now name the owner.**
   - Every line of the old file is in the new ones, but for its header, the `/* actions */` marker and the opening
     and closing lines of the seven listeners that became named functions. New lines are the file headers, the
     handlers' wrappers and the imports.
   - Two doc comments that had drifted from their functions (`clearOne`, `goWaiting`) sit above them again.
   - No dead code was found in the file. Comments in the stylesheet that say `app.ts` are left: a changed sheet would
     run the screen comparison for nothing.

7. **`app.ts` keeps an `export {};`, and nothing reads another module's value while the modules load.**
   - With every export gone, esbuild read the entry as CommonJS (`package.json` says `"type": "commonjs"`) and
     wrapped every module of the window in a lazy initialiser instead of laying them out in one scope. The window
     worked and every flow passed, but the modules ran in another order. The empty export keeps the bundle as it was;
     `test/rendererLoad.test.ts` fails without it.
   - The modules import each other in cycles, so the order they run in follows the imports: `ui/history.ts` now
     reaches `composer.ts` (it imported `app.ts` before, which was already running), and through it `away.ts` runs
     before `core.ts`. `away.ts` read `isMac` at its top level (`AWAY_KEY`), which would have been undefined: the
     Away button's tooltip would say `Ctrl+Shift+A` on macOS. It is a function now (`awayKey()`), like `keyLabel`,
     `besideKey` and `undoKey` beside it; the same test fails on a top-level read of `isMac` outside `core.ts`.
   - Checked for the rest by comparing the two bundles: every top-level statement that reads a name set later in the
     bundle, on `main` and on this branch. `AWAY_KEY` was the only read that is new.
   - Rejected: handing `history.ts` and `palette.ts` what they need through a hook at start-up, to keep the old order
     (more new code than the one line it saves, and the order would still hang on which import comes first).
