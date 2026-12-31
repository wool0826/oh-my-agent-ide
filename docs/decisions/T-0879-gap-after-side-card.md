# T-0879: What follows a card in the sidebar stands off from it

1. **The gap between two cards (`--space-6`) also comes after a card when a plain row follows.**
   - Only a card after a card had it, so "Recent merges", the line and the rows that left touched the merge under way.
   - It belongs to the card's next sibling, whatever that is: it comes once, and not at all when there is no card.
   - Rejected: a margin on "Recent merges" (it would also stand off from the rows of the line, which it belongs with,
     and from the heading when it is alone).
2. **"Starts next" is one group of icon and words in the middle of the card (the user's wish), 8px from the row above and the border below.**
   - A name too long for one line wraps inside the card's margins and its lines start at the same edge, so the icon stays
     beside the first line. Rejected: centred lines (the icon would stand apart from the words).
   - Several of them stand `--space-4` apart, closer to each other than to the row and the border.
3. **The tests that hold a merge in the e2e flow end by themselves after two minutes.**
   - A flow that failed before it let them go left them running, and the run of that file never ended.
