# T-0645: Worker list, Worker screen and Changes (audit bundle 2B)

1. **The Worker's header goes by its own width, not the window's.**
   - The "Open" label hides when the header is under 690px inside its padding. By the window's width (1000px) the title was
     cut worst just above that, where both sidebars still take their room.
   - The header is a size container in one pane too, as it already was in two (T-0396).
2. **One function sets the Worker composer's hint.**
   - `renderComposerDecision` has the decision its text answers, so it also names the Worker for a normal message (T-0352).
     Two functions set it before, and which ran last decided what showed.
3. **A disabled "Split" says why in its tooltip: its name and "pane too narrow".**
   - Rejected: a line of text beside the control.
4. **A checkpoint before review comments keeps their heading as its label; the window shows "Review comments".**
   - The heading is one constant (`REVIEW_HEAD`) for the message, the label and what is shown, so checkpoints saved
     before this are named too.
   - A list's entry can have a `tag` beside `sub`: the time is never cut, the label gives way.
5. **Two panes leave 8px on the left, between and on the right.**
   - The right sidebar has its own 8px, so the panes add theirs only when it is put away or a drawer.
6. **Changes fade out below the floating composer, at the bottom only.**
   - The same end as a conversation's (I1). Rejected: a fade at the top, where the list has no header floating over it.
