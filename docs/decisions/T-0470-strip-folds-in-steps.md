# T-0470: the top strip folds in steps

1. **The strip measures its room and folds in steps, least needed first (audit T-0468 H1).**
   - `shared/stripFit` `stripLevel` picks the step from what the window measures (sidebar.ts `viewTips`): the chips'
     words (warning chip, Away) to icons, the rings after the first two into the `+N` count, the view tabs' names to
     icons (follows T-0396), and last the tabs' place after the sidebar (they start at the strip's start). The task's
     order; the audit had the rings last, the task put them before the tabs.
   - Each step is laid out with nothing shrunk, the auto margins off and the resource chip left out, in one frame
     (`.toolbar.fit-measure`), so no step paints clipped. The resource chip still gives way before any step (T-0396,
     T-0446).
   - A step unfolds again only with 24px to spare, so a width at the edge does not flip it.
   - The fixed 1100px folds of the warning chip and Away are gone; the 900px icon tabs stay (a narrow window before
     it is measured).
   - The fourth step was added because with the warning chip's word at 960–1020px (the sidebar still open) the first
     three did not fit. Rejected: fewer rings than two (the task keeps two).
   - That step changes 9A's rule (#222) that a short strip cuts the tabs' end and never moves their start: the task
     asks for nothing clipped, so at the last step they start at the strip's start (strip.e2e checks either place).
     It overrides the board's kept place (T-0352) too.
   - Both counts are drawn (`.ucount`, `.ucount.ufold`) and the step shows one, so folding is a class, not a redraw of
     the rings.
   - The count after the rings is every account without a ring (`activeOf`), a timed pause too; before, only those
     switched off counted, so a timed pause was in neither.
2. **While the tabs slide left with the sidebar folding, the rest of the strip keeps its place (audit M2).**
   - The tabs slide on the compositor from where they were (T-0402), while the chips and rings after them moved at
     once into the room they left, under the sliding tabs. The room is now held after the tabs (`margin-right`, the
     slide's distance) for the slide's time, then the strip is measured again. Sliding right needs nothing: the strip
     makes room first.
   - Rejected: sliding the margin itself (layout on every frame, what T-0402 avoided).
3. **Checked by measuring, not pictures.**
   - Korean and English, dark and light, with and without the fake badge and the warning chip's word, every 10px from
     900 to 1920px and every frame of the sidebar folding and opening: nothing clipped, past the end or overlapping
     (1104 readings; on main 68 of 872 failed). The layout e2e flow keeps a short version.
