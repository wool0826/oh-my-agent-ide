# T-0509: File viewer Markdown, option A (tidy)

1. **The richer Markdown look applies to the file viewer only (`.fv-md`), never to chat.**
   - Chosen: every rule sits in the file viewer group of `styles.css` under `.fv-md`; chat bubbles and plan cards keep their look.
   - Why: the user picked option A from the T-0505 mock-up for the viewer; chat has its own density.
2. **Tables in the viewer break Korean text by word, not by character.**
   - Chosen: `word-break: keep-all` with a minimum cell width; a wide table scrolls sideways inside its rounded frame.
   - Rejected: squeezing every column to fit, which split Korean words one letter per line.
3. **The h2 accent bar is `.2em` wide, not a pixel value.**
   - Why: no width token fits a 3px bar, and em scales with the heading; no new token needed.
