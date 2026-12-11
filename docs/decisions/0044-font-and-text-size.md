44. **Font and text size** (from PR #1) are set in Settings → Display and stored as `fontFamily` (empty = system font) and `fontSize` (10–20 px, default 13) in `settings.json`.
    - The chosen font applies to all UI text, with the system fonts appended as fallbacks. Code and logs keep the monospace font.
    - Text size scales every font size relative to 13 px (`--ui-font-size`, `--px`); window and panel widths stay the same.
    - Changes preview live in the settings sheet and revert if you close without saving.
