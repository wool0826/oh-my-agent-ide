342. **A custom theme can be made from three key colours (background, text, accent) with contrast, surface spacing and a flatness slider for
     all depth plus one per part (gradients, shadows, dividers); every other token is generated and stays editable by hand** (T-0259, brought back by T-0283, option 1
     "전체 + 세부" of the T-0257 mock-up, which the user chose; follows 332).
   - The generator (`src/shared/themeKeys.ts`) writes `oma.*` colours, so the theme rules, hand edits, the contrast fix and export work as for
     an imported file. Text, status, syntax and ANSI colours are the base look's hues mixed and lifted to 3:1 (4.5:1 for secondary text) on
     the generated background, not new hues picked from the accent. Rejected: deriving a whole hue wheel from the accent (status colours lose
     their meaning).
   - The type (dark/light) follows the background key; there is no type switch for a key theme.
   - Flat 0 is the app's own depth, 100 removes gradients, glow and shadows; dividers keep 35% so surfaces stay apart. A part slider set by
     hand stops following "All" until its undo button. Option 2 (one flatness per key colour) was not chosen.
   - Surface spacing also scales the see-through surfaces; those values sit under `prefers-reduced-transparency: no-preference` and the
     app's reduced-transparency setting, and high-contrast themes get none.
   - Keys and flatness are saved with the theme; export writes the generated colours only (VS Code files have no depth), so a re-import
     keeps the colours but not the flatness.
   - The before/after preview stays at the top of the editor while scrolling (sticky), so every slider shows its effect.
