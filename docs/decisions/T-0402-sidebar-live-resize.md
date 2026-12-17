# T-0402: The main column follows the sidebars as they move

1. **A sidebar's column opens and closes with its panel, frame by frame, so the main column's width follows it (reverts T-0398 A3).**
   - `.win` transitions `grid-template-columns` on `--dur-slow` / `--ease-standard` again, the same timing as the panel's
     fade and slide. The `.panel-out-side` / `.panel-out-ins` hold (a 0s transition delayed by `--dur-slow`) and its
     timer in `togglePanel` are gone: they made the main column keep its width for the whole motion and jump at the end.
   - The view tabs keep T-0398 A11's compositor slide: it runs on the same token duration and easing, so they stay on
     the sidebar's edge while it moves.
   - Reduced motion: the duration tokens are 0, so the columns and the panel change at once, together.
   - Rejected: keeping A3 and animating only the main column (the same frame-by-frame reflow A3 avoided, with more
     rules), and a JS-driven width (more moving parts than the CSS transition that worked before).
