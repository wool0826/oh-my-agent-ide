# T-0664: a waiting row names the task it starts after

1. **Short of room, a waiting row drops the repository first, then the title's end; the task id always stays.**
   - The repository shortens down to about five letters' width and then goes whole, as a stub of a letter or two says nothing.
   - The words around the id ("starts after", "끝나면 시작") come before the title: the id already names the task, and its card gives the full title.
   - Layout only (`refRow` in `ui/taskRef.ts`, `.ref-row` in `runcard.css`), so it follows the sidebar's width with no measuring script. Rejected: putting the repository last, which changes the rows that fit today.
2. **Only rows of a task that waits for another one use it.**
   - Rows with no dependency keep the plain line. The board's cards wrap and have no repository, so there the title is only kept inside the card. The Worker list shows the id already and is left alone.
