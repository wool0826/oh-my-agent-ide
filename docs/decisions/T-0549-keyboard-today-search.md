# T-0549: Today shortcut, Today labels, focus reveals, palette and settings search

1. **Today opens with Ctrl/Cmd+8, the next number after the seven views.**
   - The number keys now follow `VIEWS` order, so Today comes last as 8.
   - Rejected: Ctrl/Cmd+0 from the audit (T-0544 c6). It is the zoom reset already handled in the main process.
2. **A running or waiting task shows only in the Running list, not in a topic or area card too.**
   - The cards leave such tasks out; a card with only running tasks goes away, and a card that had one keeps the run icon.
   - The layout stays as it was: no block was moved or removed.
3. **A row's words fall back to the task title when the summary pass names a task id (`T-0123`).**
   - Only ids of four digits or more count, so a name like `T-800` stays.
   - An id is the pass's working label, not words a person reads ("What T-0003").
   - An area tag that repeats the card's own name is not shown.
   - The fake summary pass now writes `Update <area>`, the form a real pass gives.
4. **Every hover-only action also shows while focus is inside its row (`:focus-within`), or on the focused button itself.**
   - Covers the reply and bookmark corner, the clear button, file and history actions, code copy and screenshot buttons.
   - A selected sidebar row keeps its clear button shown.
   - Left out: the R and B message keys from the audit, since they are new shortcuts beyond the focus reveal.
5. **The palette gains Today, Away mode on or off, the other theme, Stop, and merge all.**
   - Stop names the Dispatcher when it is busy, or the open Worker when it can be stopped.
   - Merge all shows when the sidebar's Merge N button does. Picking it arms that button's two-step ask and moves the focus to it; the merge waits for the second press.
   - Rejected: merging straight from the palette, which would skip the confirmation for a step that cannot be undone.
   - The theme item switches to the other look: the theme saved for that look when it has it, else the built-in light or dark.
6. **The settings search matches rows, not only panes: every query word in a shown row's label or control names, in any order.**
   - A row's current value (an email, a model name) is not searched, so a short query does not ring every row.
   - A pane with no matching row still matches its name and headings as one phrase, as before.
   - The matching rows get the 2px accent ring (selection is a ring), and the first comes into view in the pane on screen.
   - Rejected: hiding the rows that do not match, which would change the pane layout while typing.
   - Left out: the account add as an icon button from the audit, a layout change outside the search.
7. **Card buttons on Today's decision rows are left out.**
   - They add elements to the screen beyond what the task asked.
