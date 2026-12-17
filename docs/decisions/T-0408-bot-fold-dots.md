# T-0408: The folded Bots section's dots

1. **A folded bot's dot shows how near its next run is: grey when it is more than 60 minutes away (or no run is planned), a blue tint within 60 minutes, and solid blue within 5 minutes or once due (`shared/botSide.ts` `dotStage`, `DOT_SOON_MIN`, `DOT_NOW_MIN`).**
   - The next run is the one the sidebar row already shows (`nextRun`: the script's next run or the first planned trigger, whichever comes first).
   - The colours go from idle grey towards the run colour as the run comes closer. The tint is `color-mix` of `--state-run` and `--state-idle`, so it follows both themes.
   - Rejected: a traffic-light scale (green, orange, red). Red already means a failing script and orange means waiting for the user, so the dots would contradict themselves.
2. **A state that matters more than the time wins over it.**
   - Working: blue with a halo that pulses.
   - Script failing (3 failed runs in a row, `FAILS_ERROR`): red.
   - Waiting for the user (a decision, a changed script, a secret with no value): orange.
   - Held by a usage limit: an orange ring.
   - Paused: a grey ring.
   - The pulse comes only from the working state, the same state that spins the running glyph (follows T-0405), so it stops when the bot's task ends.
   - With reduced motion, the halo stays but does not move, which still sets it apart from "due now".
   - The needs-you dot was blue (the same colour as running); folded, it is now orange, because blue now means time to run.
3. **Each dot is a button that opens its bot, like the bot's row. Its tip and name say the bot's name and the time left (`Now`, `7m`, `3h 5m`, `1d 2h`), or its state when the state wins.**
   - A button gives the dot keyboard focus and a name for screen readers. The tip is the app's `data-tip` line, with no sentence.
   - It is a fixed 12px box. Hover changes only the fill under it, so the heading never changes size (follows T-0401 and T-0404).
4. **The dots follow the clock without a redraw: every 15 s, only `.bot-fdots` is patched in place (`patchInto`, T-0395), and a tip that is showing is updated.**
   - The timer does nothing while the section is open or there is no bot. 15 s is short enough for the 5-minute stage and for the minutes in the tip.
   - Rejected: redrawing the sidebar on a timer.
