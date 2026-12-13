# T-0359: The usage popover's interval is a dropdown (changes T-0352 usage popover, 1)

The user asked for a list that drops from the interval chip. These are the choices made on the way.

1. **The list is the app's popover list (`openPop`), a `listbox` hung from the chip.**
   - The same list as the model and repository pickers: the interval in use is ticked and takes the focus, the arrows move, Enter or Space choose, Escape closes it with the focus back on the chip, and it goes over the chip when there is no room under it.
   - The chip has `aria-haspopup="listbox"` and `aria-expanded`; the list is named `Refresh usage every`. An arrow key on the chip opens it, and the chip again closes it.
   - The in-foot choices of T-0352 are gone, with their styles.
2. **The usage popover stays open under its list.**
   - The list is drawn outside the popover, so the pointer on it, the focus in it and a press on it do not count as leaving the popover. A press anywhere else closes both; Escape closes the list first.
   - New figures are not drawn while the list is open (the chip it hangs from would be replaced); they are drawn when it closes.
3. **After the list closes with the focus back on the chip, the focus holds the popover open.**
   - The list hangs below the foot, so after a choice the pointer is off the popover: closing it by the pointer's leave would hide the interval just chosen. It closes by a press outside, Escape, or the focus going on.
   - A list closed by a press elsewhere in the popover leaves the popover to the pointer, as before.
4. **A press on a list's own control counts as on it even when it lands on a child of the control** (`app.ts`, for every list).
   - The chip's label is a `span`: the press closed the list and the click opened it again, so the chip could not close it.
