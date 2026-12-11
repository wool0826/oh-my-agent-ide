373. **The Away digest's group heads have room above and below and line up with their rows** (T-0314; follows 361).
    - Each head (Waiting, Handled) is 40px tall (`--control-sm` + `--space-16`) with or without its button, padded 8/12 like a `.mini` row, so its icon starts at the rows' 12px edge; before, it was 28px with an 8px edge, the button touched the card's top and the two heads stacked with no gap.
    - A hairline separates the second group from the first, the same `.5px --border-subtle` the rows use; a group's first row comes 2px closer under its head so the head reads as part of its rows.
    - Only spacing changed: same markup, words and order. Rejected: a gap or a second card between the groups (a layout change).
