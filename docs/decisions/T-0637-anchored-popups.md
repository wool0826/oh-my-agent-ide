# T-0637: One popup that hangs from a button

Step 3 of the refactoring the user approved. The user chose to align what had drifted apart: the usage popover follows a
change of window size, and Away's popover is kept inside the window and moves in and out like the others.

1. **`anchoredPop` in `ui/popup.ts` opens, places, follows, closes and gives the focus back; a popup's own file only draws it.**
   - Used by the list, Away's popover, the resource popover, the usage popover, the colour picker and an account's menu.
     It registers the layer (T-0636) and watches with `watchPop`.
   - What really differs is an option: where it is placed, whether its element stays in the page, when and where the
     focus goes back, which other presses count as its button's.
   - Left out: the context menu and the composer's lists. They open at a point or a field and are not in this step.
2. **The usage popover stays open when the window is resized and moves with its rings.**
   - "Follows a change of window size" is read this way because it closed on a resize already, through a line in `app.ts`.
   - The strip fits its parts over the frames after a resize, so the popover is placed until the rings have been at rest
     for 4 frames. If the rings leave the screen, it closes.
   - The interval's list on it closes like every list; the focus goes back to its chip, so the popover stays open.
   - The other five close on a resize, as before.
3. **Away's popover is placed by the rule of the other two (`dropPlace`), on both axes, and again when its content changes.**
   - Before, only its right edge was kept inside.
4. **The motion of a popup that stays in the page is one class, `.pop-mv`.**
   - It was part of `.upop`; Away's popover now has it in place of the menu's opening animation, and it also moves out.
   - Rejected: making Away's popover an `.upop`, which would change its look.
5. **An account's menu is a layer of its own, of the kind of what asks inside Settings.**
   - Back still closes the menu alone and Settings stays; as a `menu` it would hang on the screen and Settings would
     close with it.
6. **The colour picker's swatch does not get `aria-expanded`.**
   - It is drawn again with every colour picked and would lose it at once.
