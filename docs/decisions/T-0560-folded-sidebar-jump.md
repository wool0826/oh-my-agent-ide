# T-0560: A jump never slides the window past a folded right sidebar

1. **The page is `overflow: clip`, not `hidden`.**
   - A folded right sidebar keeps its width just past the window's right edge. `hidden` still lets a script scroll the body, so `scrollIntoView` on a card in it slid the whole window 340px left and left an empty strip.
   - On the body, `clip` makes no scroll container, so a later scroll to something in the folded panel cannot slide the window either. (On `html` it reaches the viewport as `hidden`; the body's `clip` is what holds the panel.) Inner lists and `position: sticky` keep their own scroll containers.
   - Rejected: giving the folded panel `display: none` or zero width, which would change its fold animation and the layout (out of scope).
2. **A jump does not scroll to or flash a card in a folded right sidebar (shared/panelWidth.ts `revealInPanel`).**
   - Applies to a task chip (`jumpToTask`, from the chat, Today, the board and the sidebar's queue line) and an auto-approval row (`aa-select`).
   - Folded stays folded: the user put it away, and the jump still opens the Worker or selects the row.
   - With the sidebar open, or as a drawer (fixed over the main area, open or closed), the highlight is as before.
   - Rejected: opening the sidebar as `gotoResult` does, which would undo the user's fold on every chip.
