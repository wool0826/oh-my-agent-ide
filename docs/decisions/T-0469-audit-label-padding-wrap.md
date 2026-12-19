# T-0469: UI audit fixes (labels, button padding, Korean line breaks)

1. **In the usage popover the plan label shrinks before the account name.**
   - `.ua .who small` takes `flex-shrink: 1000` and keeps `min-width: 4em`; the name keeps the rest (follows the T-0468 audit, M3).
   - Rejected: a fixed share for each (the old `max-width: 60%` cut the name first).
2. **A Monitor card's label and its value stay on one line.**
   - The memory card's footer pairs (cached files, pressure) are each one nowrap group, so "● Normal" no longer drops below its label at 900px.
   - The CPU card's secondary label keeps its ellipsis: the main value keeps its room, and the cut text already has the automatic tooltip.
3. **Pill buttons have equal side padding.**
   - Settings close button: the `.btn-lg` padding on both sides (16/16, was 6/16).
   - Worker Open split button: 10/10 (was 6/10); icon only in narrow or split panes: 8/8.
4. **Korean is never split mid-word, whatever the UI language.**
   - `word-break: keep-all` moves from `:lang(ko)` to `:root`, so Korean titles in the English UI break between words as in the Korean UI.
   - English is not affected by `keep-all`; long paths and URLs still break where `overflow-wrap` says, as they already did in the Korean UI.
   - Rejected: marking user content with `lang="ko"` (needs detection in every place that shows titles).
