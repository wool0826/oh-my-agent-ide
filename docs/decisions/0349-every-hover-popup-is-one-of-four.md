349. **Every hover popup is one of four containers that share their surface rules, placement, motion and leave time; the tooltip is an ink chip** (T-0288).
   - Chosen by the user from mock-ups: the ink chip (option A), and the run card and the usage popover drawn anew as in the in-place mock-up. The usage rings are not touched.
   - The chip is dark in both themes, so it has its own tokens (`--tip-bg`, `--tip-text`, `--tip-text-dim`, `--tip-key`, `--tip-danger`, `--tip-rim`). Palette themes do not derive them: a chip that follows the palette would stop reading as a separate layer. Rejected: reusing `--surface-overlay`, which is light in the light theme.
   - A path or a URL is found from the tooltip's text (`tipKind`), not marked at its 25 call sites: nothing can be forgotten. A command has spaces and cannot be told from a sentence, so its three owners say `data-tip-kind="code"`; an error's four owners say `warn`.
   - A shortcut is one cap per key; the whole shortcut stays readable on the `kbd` as `data-key`.
   - The delay is not shared: a tooltip waits 500 ms, the usage popover and the voice fix open at once, because their content is shown nowhere else. The leave time is 100 ms, or 200 ms for a popup with controls in it (`tipLeave`).
   - The usage popover and the voice fix are placed by the shared rules (`dropPlace`, `tipPlace`) and shown with `.on` like the tooltip; the popover's `.out` class is gone. The voice fix is centred on its word and closes on Escape, a resize and window blur as well.
   - Run card: no numbers and no tick icons in the step list; the open step is raised and carries what runs now. The terminal icon it used (`s-now`) is removed, as no screen draws it.
   - Usage popover: the 5-hour and 7-day windows sit side by side, so the forecast tick shares the reset line and a forecast with text gets its own line. The interval control is 20 tall there to fit one footer row.
   - No tooltip's text changed.
