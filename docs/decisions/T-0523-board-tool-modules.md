# T-0523: Dispatcher board tools in per-group modules

1. **The 48 board tools live in `src/main/agents/board/<group>.ts`, one module per group; `boardTools()` in `dispatcher.ts` only gathers them.**
   - Groups: `repos`, `workers`, `tasks`, `queue`, `decisions`, `memory`, `app`; `handOut.ts` holds `taskFields` and the hand-out shared by `create_task`, `schedule_task` and `create_chain`.
   - Why: 14 of the last 25 PRs touched `dispatcher.ts` (about 2100 lines) and conflicted; a new tool now goes into its group's file.
   - Pure move: names, descriptions, schemas and handler code are unchanged, checked by comparing every tool before and after the split.
   - Rejected: separate `artifacts` and `usage` groups (one or no tool each today); moving the shared helpers (`ok`, `fail`, `createTask`, `clock`...) out of `dispatcher.ts` (the class uses them too, and moving them would grow the diff without cutting conflicts).
2. **The listed order is kept by `board/order.ts` (`BOARD_ORDER`); a tool not named there goes last, never dropped.**
   - Why: the order the model sees stays as before, while the groups stay coherent instead of following that order.
   - A unit test in `test/dispatcher.test.ts` asserts the full list of names in order.
