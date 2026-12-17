# T-0418: Unsized icons

1. **The script form's folder button uses the folder button of the shell bar: `.dd-ic` with `s-updown` (follows T-0398 I13/C11).**
   - #426 changed the shell bar's folder button from `.chev` to `.dd-ic` and moved its size rule with it. The script form
     drew the same button with its own markup and kept `.chev`. That `.chev` had no size rule left, so its `<use>`-only svg
     took the 300×150 default.
   - Rejected: adding back a `:is(.sh-cwd, .sh-to) .chev` rule. That would bring back a second marker for the same
     dropdown, which C11 removed.

2. **A sprite svg with no size rule is `1em` square, from a zero-specificity default in `styles.css`.**
   - `:where(svg:not([width], [height], [viewBox]):has(> use))`. Any rule that sizes an icon wins over it, so no icon that
     is sized today changes (no visual baseline changed).
   - Rejected: a `max-width` on every svg in a button. A max beats width rules, so it would cap icons that are meant to
     be large.

3. **An e2e flow checks that no icon in a button is larger than 24px on each view and each right sidebar tab, and that the
   script form's folder button is no taller than Save and on its line.** The visual test now has a `scripts` picture.
