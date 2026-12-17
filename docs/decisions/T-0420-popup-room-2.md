# T-0420: room in the "/" list, the context menu and Away

1. **A list popup's edge is 8px (`--pop-pad`, was 6px), the same as its gap from its owner.** Follows T-0417.
   - The "/" list and the context meter's menu already took T-0417's list rules (`.cpop`, `.menu`); what made them
     look tight was the 6px edge around 32px rows with a 2px ring on the chosen one. Raising the shared token widens
     every list popup alike (menus, dropdown lists, the palette's list, the composer's lists).
   - Rejected: a larger edge for these two only (the per-component drift T-0417 removed).
2. **The context meter's menu opens 8px above the composer the meter is in (was 6px above the meter).**
   - The meter sits inside the composer, so a gap from the meter left the menu 2px from the composer's edge. Now it
     sits where the "/" list sits (above the decision tray when one is up), from `POP_GAP`, not a literal.
3. **Away's body is a shared panel body (`.pp-bd`): 20px at its sides and bottom, 12px between its parts.**
   - Its own `.ap-bd` rule (16px bottom, 10px gaps) is gone. Its rows are `--pop-row-h` (32px, was 28px), the
     section names have 4px above and below, the locked pills 6px apart (was 4px). Away gets taller and still scrolls
     inside the window when short.
4. **Left as they were:** the voice popup (`.vpop`, a one-line bar over the composer) and the run card tooltip
   (`.tip.card`, 12px): neither is a list or a panel; the find bar and the checkpoint question (T-0417).
