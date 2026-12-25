# T-0628: Repository panel shows and saves its own values

1. **A text field is the field of one item: `data-keep` and `data-id` are part of its key in a patch.**
   - The patch (T-0395) reused the description, setup and run fields for the next repository, as their ids are the
     same, and left the first one's text in them; Save then wrote it to the second. With the new key
     (`nodeKey` in `src/shared/keyedList.ts`) another item's field is a new element with that item's text, and a redraw
     of the same item keeps the field, its text, focus and undo history as before.
   - It holds for every panel drawn by the patch: memos, scripts, suggestions, diff notes, a bot's secret.
   - Rejected: setting the field's value when `data-keep` changes (the undo history of one repository would reach into
     the other's), and an own id per repository (the next panel would have the same fault).
2. **Text typed for a repository and not saved is not kept when another one is picked.**
   - It was never kept as a draft of that repository; it only stayed in the reused field.
3. **"Add repository" stays pressable while its form is open; a press goes back to the form with what was typed.**
   - The button and the first-run step share `openRepoAdd`, which opens a folded or closed right sidebar.
   - Rejected: closing the form with Escape, which would drop the text.
4. **A row of the repository's task list opens the task as a task chip does (`task-ref`); the PR link stays its own.**
   - A task cancelled before a Worker took it leads nowhere (`refJump`, T-0487), so its title stays text.
   - The dialog that says why a repository cannot be removed shows its tasks as the same chips; a press closes it.
5. **The Worker tab asks for a pick only while there is a Worker or a waiting task; an empty Repositories tab never does.**
6. **The picture test keeps a repository's path on one line.**
   - The path ends in the run's own random folder name, which took one more line in some runs and moved all below it, so
     the After merge pictures failed now and then. Rejected: a wider tolerance, which would hide real changes.
