# T-0504: the file viewer's own width

1. **The right sidebar keeps a separate width (`oma.viewW`) while it shows the file viewer; every other view uses the panel width (`oma.insW`).** Changes the first-open widening in T-0502 (its decision 4).
   - Cause of the bug: the right sidebar had one width for every view. A width set for reading a file (widened to 560 on the first open, or dragged up to 960) stayed on the task screen. The Worker's panel only has short rows, so most of it was empty space on the right.
   - Chosen: the viewer opens at 560 until it is dragged. A drag, arrow key or double-click while the viewer shows changes only the viewer's width. Leaving the viewer, by its back button, another tab or another view, puts the panel width back.
   - Rejected: capping the right sidebar at 640 outside the viewer. #242 raised the maximum to 960 on purpose. Also rejected: a width per view, which is more state than the bug needs.
2. **A stored width of 560 or more, saved after the viewer was first seen and before `oma.viewW` existed, moves to the viewer once, and the panels get the default 344 back.**
   - Why: the one shared width was most likely set for the viewer, and keeping it would leave the empty space in place after this fix.
   - A narrower stored width stays as the panel width.
   - Without `oma.fileViewSeen`, nothing moves.
   - The rule is `insWidths` in `src/shared/fileView.ts`.
