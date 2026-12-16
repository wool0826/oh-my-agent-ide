# T-0381: Board progress and keyed redraw

1. **The board is drawn again by key, not from scratch.**
   - Cause of the flicker: `renderBoard()` set `#board-main`'s `innerHTML` on every state update that touched the
     `frame` or `workers` panels (usage clock, any Worker activity), so every card was a new element: hover and its
     buttons went away, an open menu closed and the running step's halo started over.
   - Now the tabs and columns stay; each column keeps a card whose markup is the same (shared/keyedList.ts), draws a
     changed one anew and moves a card only when the order changed. The ring and the Tab stop are set after the draw.
   - One-shot motion classes (`just`, `adv`) are no change, so a step's pop plays out on the next update.
   - Rejected: a generic DOM morph library (a dependency for one view); skipping only identical states (a clock tick
     would still redraw everything).
2. **A running card draws the sidebar's Stepper.**
   - Same markup, colours and states as the sidebar's row (`stepperHtml`, `stepState` from ui/sidebar.ts); the board
     keeps its own record of steps drawn, so both play a step done once. The tooltip lists every step, as on the row.
   - The card also says "stalled" as the sidebar does (decided by the Worker, follows T-0352).
