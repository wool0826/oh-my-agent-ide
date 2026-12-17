# T-0413: Idle Workers in the left sidebar

1. **The left panel lists idle Workers in a Workers section under Running: the ones active last first, five at most, then a "Show all n" link to the Worker list (`shared/sideRail.ts` `idleWorkers`, `IDLE_SHOWN`).**
   - Why: an idle Worker (its task done, not archived) had no row anywhere in the left panel. Since T-0388 hid empty headings, a window with nothing running showed no Worker at all, which read as Workers missing.
   - Only Workers on no other row: one running, stopped by an error, with a PR in review or with a queued task is listed there instead, so a Worker shows once. This also lists an idle Worker whose PR is being merged, which had no row before.
   - Same row as Stopped with an error (`workerRow`: icon, title, "W-id · repository · time"), so it opens, stops and selects as the others do, with no new component. Drawn with the panel, so the panel patch keeps the rows' elements as Workers start, finish or change state (T-0395).
   - Like every section, it is not drawn when empty (follows T-0388).
   - No rail button: the rail keeps its eight fixed buttons (follows T-0248, 334). Rejected: a ninth button, which would shift the history group.
   - Order: the Worker's last activity (`lastActiveAt`), ties by id. A Worker selected in the Worker list further down than five gets its row after them, so its ring stays (selection is a ring).
   - Rejected: listing every idle Worker, which grows the panel with many old Workers (the user had 12). Rejected: folding them into Running, whose count and rail glyph mean work under way.
