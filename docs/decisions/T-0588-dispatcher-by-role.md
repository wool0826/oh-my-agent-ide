# T-0588: The rest of dispatcher.ts split by role

1. **`src/main/agents/dispatcher.ts` keeps the Dispatcher's state and its public methods; what it does is in `src/main/agents/dispatcher/<role>.ts`.**
   - Seven role files from the 1,385 lines: `prompt` (the system prompt, `repoLine`), `session` (which agent runs it,
     when a new session starts, what the session reports), `turns` (what goes into a turn and in which order, what a
     usage limit or a bot's turn holds back, bot runs), `news` (turns Worker news starts, and how far the Dispatcher
     goes by itself), `cards` (decision cards, notes, `run_script`, `update_app`, the link between a turn's messages
     and its cards), `tasks` (`createTask`, `assignedEvent`, revert, `undoAttempt`), `lines` (what the board tools say
     of Workers, tasks and accounts).
   - `dispatcher.ts` (356 lines) keeps the class with every field, what starts a turn from outside (`send`,
     `shellDone`, `decisionAnswered`), `sayScope`, `taskBot`, `stop`, `compact`, `clear`, `close`, `memorySaved`,
     `refreshContext`, and the `dispatcher` instance.
   - Follows T-0523 (the board tools by group) and the shape of `workers.ts` with `workers/`.

2. **A moved method is a function that takes the Dispatcher first; the class keeps a method of one line that hands over to it.**
   - The 27 moved methods read as before with `this.` written `disp.`; they call each other through the class
     (`disp.open()`, `disp.deliver(…)`), so no role file imports another for that and the callers outside
     (`dispatcher.wake()`, `d.postDecision(…)` in the board tools, the tests) are untouched.
   - The fields and the methods that were `private` are public now: TypeScript has no access between files of one
     folder. The class comment says who they are for.
   - Rejected: role files calling each other's functions directly (`turns` needs `session` and `news`, `news` needs
     `turns`, `session` needs `turns`: three cycles); several classes that share the state (the turn's fields are
     read by every role, so it would be one state object passed around under another name).

3. **No role file and no board file imports `dispatcher.ts` for a value, only for its type.**
   - Before, every board file took `ok`, `fail` and the helpers from `dispatcher.ts`, which imports the board: a
     cycle. They now come from where they live (`board/reply.ts`, `dispatcher/lines.ts`, `tasks.ts`, `cards.ts`,
     `prompt.ts`), and `dispatcher.ts` is the last of them to load.
   - One older cycle is left as it was: `workers.ts` imports `botBuild.ts`, which needs `createTask`, which needs
     `workers` (through `dispatcher.ts` before, through `dispatcher/tasks.ts` and `lines.ts` now). Nothing in it
     reads another module's value while loading. Rejected here: handing `botBuild.ts` its `createTask` at start-up
     (a change to how bots are built, outside a move).
   - `test/dispatcherRoles.test.ts` fails on a value import of `../dispatcher` in either folder, and on a function
     that takes the Dispatcher first without its method on the class.

4. **The tool list is `board/list.ts`; what one board file alone used moved into it.**
   - `boardTools` and `boardServer` are in `board/list.ts`, `ok` and `fail` in `board/reply.ts`; `sleepWhenDone` went
     to `board/app.ts` beside its tool, `SPEND_NOTE` and `UNSURE_NOTE` to `board/tasks.ts`. The tools themselves were
     not moved again.

5. **The prompt and the tools were compared before and after by a script, and are the same.**
   - `systemPrompt()` for Claude and for Codex with connectors, effort per task and automatic artifact replies each on
     and off, and with the user's rules on (17 texts), with two repositories registered: equal character for
     character.
   - `boardTools()`: the 48 names in order, each description, annotations and input schema, and the list Codex gets
     (`codexToolsFrom`): equal. The handlers' source differs only in two names the bundler numbers (`fail2`,
     `clock3`).
   - Every line of the old file is in the new ones, but for the 27 method headings, the two `this` arguments and one
     comment that named the folder.

6. **The merge queue's map: a role file runs what `dispatcher.ts` runs, and its own area.**
   - `agents/dispatcher/` runs `chat` (as `dispatcher.ts` does) with the smoke files; `cards.ts` also `decisions`,
     `tasks.ts` also `workers`, `session.ts` also `workers` (by its name, as before). `board/list.ts` and
     `board/reply.ts` run `board` like the other board files. No path runs less than before.
   - Follows T-0570 and T-0584.

7. **Nothing was removed; two comments sit above their functions again.**
   - No dead code was found. The comment of `heldNote` had drifted above `tellRuns`, and that of `refreshContext`
     above `memorySaved`; both are back.
