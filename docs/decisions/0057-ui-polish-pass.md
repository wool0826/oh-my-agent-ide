57. **UI polish pass.**
    - Selection prompts and "nothing here" states show a title only. The sidebar's "nothing in progress" is one quiet row instead of a large block. The first-run chat and empty Repositories views keep their one line of guidance, since adding a repository only works through the chat.
    - The settings account badge used the global `.pill` class and turned every status pill blue (idle Workers looked busy). It is now `.plan-badge`.
    - The Worker conversation subtitle shows repository · branch · model.
    - Long paths: the Repositories inspector shows the last three segments with the full path on hover; the IDE home field in Settings scrolls to the end.
    - A Worker's final report shows its `RESULT:` line as a bold summary with PR and file chips, instead of the raw `RESULT:`/`PR:`/`FILE:` lines.
