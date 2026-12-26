# T-0652: Fixed-width font, light theme buttons and colour tokens

1. **The mono font token names the Hangul fonts; the terminal reads the token as it is.**
   - `--font-mono` ends with D2Coding, Malgun Gothic and Apple SD Gothic Neo before `monospace`, in the order the side
     terminal already used. `termFont` in `src/shared/pty.ts`, which added the same three, is gone: one list, one place.
2. **Every control to press or pick from sits on `--surface-track`, in its own base rule.**
   - Buttons, dropdowns, steppers, the font field and the bot templates. Raised is white in light and has no edge on a
     white card. The rule T-0396 made for decision cards only is removed, since `.btn` itself now does it.
   - Rejected: a new token for controls. The track's value already fits both themes (dark moves from .075 to .07).
   - The surface spacing of a custom theme now scales the track too, so buttons keep following it as they did on raised.
   - Link, file and PR chips, bubbles and picture tiles keep `--surface-raised`: the finding is about buttons and
     dropdowns.
3. **The contrast report checks a button in a card, and two dark text colours are a little lighter for it.**
   - It only had a button in a panel. In a card, dark red and blue text reached 4.29 and 4.31 of the 4.5 needed, as they
     did before this change. `red.300` is now `#ff948e` and `blue.300` `#70b7ff`, the least lift with some room.
   - Rejected: a fainter fill in dark, which would make buttons harder to see.
4. **A pill in a result row is left out of the row's text colour, whatever its tone.**
   - With `:where(:not(.pill))`, so the rule weighs what it did and still gives way to the same later rules.
