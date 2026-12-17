# T-0433: Two control sizes, set by place

1. **Controls come in two sizes, set by where they sit (`src/shared/controlSize.ts`, option B of T-0425): 28 in a row, card, list or popup, 32 in a pane's head, the composer, Settings or a dialog foot.**
   - Tokens: `--ctl-row` (28) and `--ctl-bar` (32), plus `--ctl-mark` (20) for a ✕ or ↕ inside a field or chip, hit at 24.
   - `--control-sm` (24) stays for the parts that are not buttons (segments, chips, line heights).
   - Rejected: option A (24/28/32), which kept a third size for rows; option C, which also changed every capsule into a rounded square.
2. **`iconButton`, `closeBtn` and `ddTrigger` take a `place` instead of a size class (UI audit C9–C11).**
   - An icon button in a row or popup is the ghost one; in a pane's head or Settings it is filled.
   - `cls` now only adds a hook class (`row-act`, `ubtn`, `combo-btn`) and no longer replaces the look. `own` keeps a control that has a look of its own outside the families (the composer's voice buttons).
   - The one-off shapes of `.row-act`, `.disc`, `.ubtn`, `.tm-ib`, `.tm-close`, `.grant-x`, `.achip-x`, `.combo-btn`, `.rchip button` and `.cerr button` are gone. The classes remain as hooks for code and tests.
   - The shell's folder and relay pickers, the side question's pickers, the usage interval and the bot detail's pickers are `ddTrigger` with the compact `.dd-sm` (28). Settings' own pickers stay 32.
3. **A larger button inside a row keeps the row's height.**
   - A row action and a disclosure take the old 24 (or 18) in the row's line through negative block margins, so a row is as tall on hover as without (follows T-0401).
   - The room kept for result and card buttons (`.res-t`, `.aa .q`, the bot card's float) follows `--ctl-row`.
4. **A dialog's foot is a bar: its text buttons are the large size (32), and so are a bot's head tools and the bot's composer send button.**
