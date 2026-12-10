340. **The "Needs your decision" glyph is a fork drawn as a line in the ask colour, with no disc under it** (T-0260, brought back by T-0283, option 3 of the T-0257 mock-up; changes the disc of the design system's agent states).
   - `g-ask` in `src/shared/icons.ts` is the mock-up's fork on the 24 grid with pack A's 1.5 line; `.k-ask` paints it in `--state-ask`. The solid disc and its "!" are gone, so every place that draws the glyph (rail, toolbar, sidebar rows, palette) changes at once.
   - The count badges and the "Needs your decision" pill keep the solid ask fill: a number or a word on a fill reads at a glance, a line glyph does not need one.
   - Rejected: the filled disc it had, and the mock-up's other glyphs (the user picked this one).
