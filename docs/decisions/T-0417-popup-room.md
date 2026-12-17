# T-0417: room inside popups

1. **Every floating surface takes its room from six `--pop-*` tokens in `tokens.css`.**
   - `--pop-pad` 6px (a list popup's edge to its rows), `--pop-row-h` 32px and `--pop-row-x` 10px (a row in a menu,
     the palette or the composer's list), `--pop-inset` 20px (the sides of a popup's header, body and foot, the usage
     and resource blocks, the palette's field), `--pop-gap` 8px (from what opened it), `--pop-min-w` 200px.
   - The rules are shared: `.menu, .cpop, .cmdk-list` for the edge, `.menu-item, .cpop-it, .cmdk-it` for rows,
     `.menu-h, .cpop-h, .cmdk-g` for group names, `.pp-hd / .pp-bd / .pp-ft` for panels. The components' own rules no
     longer set these.
   - Rejected: per-component paddings (the drift this task fixes), and new `--space-*` steps (the scale has all of them).
2. **Rows in menus and lists are 32px high (was 28px), with 10px at their sides (was 8px).**
   - Long menus still fit: they are placed with `menuPlace`, which keeps them 8px inside the window, and lists scroll.
   - The palette shows about one row fewer in its 440px; kept, as its list scrolls.
3. **A popup opens 8px from what opened it (was 4px for menus, 6px for lists and popovers).** `POP_GAP` in
   `shared/menu.ts`, the same as `--pop-gap`; a unit test keeps the two equal. A list or the colour picker flips above
   its owner when the room below, less the gap and the 8px edge (`MENU_EDGE`), is short. The tooltip's distance stays
   at 6px (`TIP_GAP`): it is a label, not a surface.
4. **A list opened from a short control is at least 200px wide (`--pop-min-w`).** `openPop` sets
   `max(var(--pop-min-w), owner width)`, so the CSS token stays the one source.
5. **Panels: 20px at the sides, 8px above and below the header, 12px between body parts.** Dialogs, Away's popover, the
   usage and resource popovers (360px wide, was 340px, so their content keeps its width), the colour picker (248px,
   was 232px). The tooltip's padding is 6px 10px (was 4px 8px) and a toast's 6px 8px 6px 16px (was 4px 6px 4px 12px):
   both are boxed floating surfaces.
6. **Left as they were:** the find bar and the checkpoint question (bars inside a pane, not popups), Settings (a full
   window), and the sidebar rows and cards (T-0414 checked them; T-0396 / T-0401 / T-0404 sizes kept).
