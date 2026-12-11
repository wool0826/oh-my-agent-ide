158. **The chat folds hand-outs, shows the Dispatcher's status above the composer, and states results plainly** (T-0045 Group C, #124).
    - **Hand-outs:** the "Created W-xx" and "Gave … to W-xx" lines of one turn (from one message of the user to the next) are one block with a row per task and its state now. It folds itself once every task is done or stopped; its header folds it by hand, and that choice is kept by the run's first task. Main tags the lines (`ChatItem.sub = 'handout'`); lines saved before stay single lines.
    - **Status line:** while the Dispatcher works, the composer shows what it is doing, a clock from `busySince`, and Stop; the Chat tab gets a dot. The chat's Send stays Send, since a message joins the request in progress.
    - **Context ring:** ring only under 50%, numbers from 50%, orange with a Compact chip from 80% (the same thresholds as Workers in decision 153).
    - **Results:** no `RESULT:` label, the time taken and "N of M steps" in the title, and a long summary expands in place.
    - **Toasts:** at most 3; clearing a list has Undo; errors stay until dismissed and are dropped last.
    - **Settings:** units beside numbers, and 0 reads "Never" instead of a "0 = never" note. The empty chat has three starters that fill the composer.
