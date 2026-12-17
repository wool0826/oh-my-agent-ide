# T-0396: broken UI and small hit areas (UI audit T-0384, L1-L12 and H1-H20)

1. **The view tabs are icons whenever their names do not fit the strip, not only under 900px.**
   - The window lays the tabs out with their names, in the same frame, and keeps icons when one runs past the row or
     wraps (`shared/viewTabs` `tabIcons`); a ResizeObserver on the strip and its buttons and the end of the sidebar's
     slide check it again. The 900px rule stays as the first look before that measure.
   - Why: with the sidebar open, 960-1050px windows cut Repositories, Memory and Board with no sign (L1). The Worker,
     Board and Bots views at 1280px with a Next pill also cut Board by a few pixels, so they now show icons too.
   - Rejected: a container query on the strip (the tabs' room depends on its other buttons, not on the strip's width);
     a larger breakpoint (still wrong with a wide sidebar or a large text size).
2. **In a window up to 1100px the Away button is the cup alone, on or off; its count rides on the corner (L3).**
   - Same badge place as the strip's other buttons; the name stays in its tooltip and aria-label.
3. **A Worker pane narrower than 330px puts its tabs on a line under the title, ⋯ and close (L2).**
   - A container query on the pane header; wider panes look as before. Rejected: icon tabs in panes (a new look for
     a rare width) and raising `PANES_MIN` (two panes would show less often).
4. **Chips and badges follow the text size without spilling (L4, L5).**
   - Fixed `height` became `min-height` on the dock and terminal tabs, chips and small buttons.
   - The 16px badges take `--fs-badge` (new token: `--fs-caption2` held at 12px), like `.sqb i` already did.
5. **Status rings, dots and marks use `--state-wait`, not `--warning` (L6).**
   - The same orange in dark; in light, orange-600 instead of orange-500, which is 3:1 on white.
6. **Toasts stand above the composer in sight and its open decisions tray, centred on its column (L7).**
   - `shared/popup` `toastSpot`; placed when a toast comes and when the tray moves. Without a composer in sight they
     keep the stylesheet's place.
7. **Small fixes, as the audit proposed (L8-L12).**
   - L8: while a board card's buttons show, its title's first lines give way to them (a float sized by the button
     count), instead of padding the whole card.
   - L9: every dialog's body scrolls. L10: a menu is at most 360px or the window less 16px, and its warning wraps.
   - L11: Cursor's badge is light with dark ink in dark (`--editor-cursor`, `--editor-cursor-ink` per theme).
   - L12: a decision card's other answers sit on `--surface-track`, so Deny shows on a white card in light.
8. **Every small control takes a click at least 24px across; the look stays (H1-H20).**
   - A transparent `::after`/`::before` past the control (terminal tab close, shell pick, chip x, bookmark, swatch,
     colour bar, risk badge, thumbnail, resize handles at 12px), or the control at 24px where its neighbours already
     are (terminal and dock header buttons, Bots header, retry, bot trigger chip). Links and text buttons join the
     existing 24px list. The seen box in the file list is a `label`, so its wider area ticks it.
   - H16: the thumbnail no longer clips itself (its own `overflow: hidden` cut the wider area); its picture is rounded
     instead.
   - H11: the theme editor's file/base toggle uses `.seg-s`; the `.seg.xs` size is gone.
   - H20: the session header's close is `btn-lg` like back and ⋯.
