# T-0563: Files list by date, wider right sidebar, paused icon

The user chose the date headings (option C of the T-0555 mock-up), the 480 px main area with no fixed maximum, newest
first inside a task, and the pause icon with "Paused" on every screen. What is below was left to the Worker.

1. **Each open day has a page of its own (60 files, its own "Show more"), so a folded day takes nothing from the page.**
   - The count in a heading is always of the whole day. A day opened far down shows its first files at once.
   - Rejected: one page over the whole list. Two busy days would use it up, and opening a third would show nothing.
2. **A search opens every day with a match, with one page over all the matches.**
   - A day folded during a search stays folded until the search text changes. The days the user opened or folded without a search are kept apart and come back when it is cleared.
   - Rejected: a page a day here too. A common word would open every day at once and draw several hundred tiles.
3. **Days are remembered while the app runs, not on disk.**
   - Only what the user pressed is kept. A day nobody touched follows the rule (today and yesterday open), so it folds by itself as it gets older.
4. **Creation times are read once a launch, 200 files a call, and the list is drawn again once when all are in.**
   - Until then a file counts from its task's finish, as before. Files with no creation time are asked about again when the tab is opened.
   - A creation time of 0, or none, counts as not available. Rejected: the modified time in its place; a report edited later would move to another day.
5. **The day heading has a surface of its own only while files scroll under it.**
   - In place it lies on the panel's glass, so there is no band across the panel. It uses the `scroll-state` container query, which the bundled Chromium has.
6. **Folding a day from far down in it brings its heading into view and keeps the focus on it.**
7. **The right sidebar's stored width has no upper limit; the window narrows it** (changes the 960 of the panel rules).
   - A width set on a wide screen comes back there after a smaller window. The left sidebar keeps its own 480 maximum.
8. **Paused is a state of `workerState` and of the hand-outs, after running and before queued** (follows T-0545).
   - Today and the `@` list draw a paused task with the same icon, as they take it from the same rule.
   - The Worker list's heading keeps its counts as they were.
