# T-0472: Component shapes from the UI audit (L3–L6)

The user picked L3 B, L4 B, L5 A and L6 B from the T-0471 mock-ups; these are the choices made in building them.

1. **The font field in Settings › Display is a pill like the row's dropdowns, and still a typed field.**
   - `.srow .combo .inp` takes the `.dd-btn` capsule (`--surface-raised` + rim, `--fs-body`); its placeholder (the system font) is in `--text-primary`, since it is the value in use, as a dropdown shows its value.
   - Rejected: a dropdown with a search field (loses typing), and turning the dropdowns into fields (splits `.dd-btn`).
2. **Navigation and segments are the exception to "selection is a ring": their current item is a fill (follows 178).**
   - The settings nav drops only its rim and keeps the `--surface-selected` fill, 600 and the accent icon. A ring there would look like the keyboard focus ring.
   - Written into `docs/design-system/02-design-system.md` (principle 6) and the rule in `CLAUDE.md`.
3. **A code block with no language has no bar; its copy button sits over the code's top right.**
   - `codeHead` returns only the copy button and `codeClass` adds `bare`; the code gets right padding for the button, which still shows on hover and focus like every block's.
   - Rejected: a `text` label (keeps the empty band), an always-visible copy button (a second rule beside blocks with a language).
4. **A Board card's buttons sit at the meta row's right, not over the title (follows T-0396, T-0401).**
   - `.bacts` is anchored to the bottom; the meta row of a card with buttons keeps their width and height, shown or not, so the title takes the full width and no height changes on hover. The title's float is gone.
   - Cost: a card with buttons is a few pixels taller. Rejected: buttons over the title's end (hides text, as audit L8 did) and a fixed right margin on every title line.
