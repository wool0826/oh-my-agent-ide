# T-0636: One registry for open layers and one way to open dialogs

Step 2 of the refactoring the user approved. The user chose to align the behaviour that had drifted apart, and that
Ctrl/Cmd+W with the resource popover or the colour picker open closes that popup, not what is behind it.

1. **A popup registers itself with `addLayer` in its own file; Escape, Ctrl/Cmd+W, Back and Forward all read that registry.**
   - `ui/close.ts` holds the registry and imports no feature; the order and the Back/Forward rule are in
     `src/shared/layers.ts`. What Ctrl/Cmd+W does with the focus moved to `ui/closeKey.ts`.
   - A layer picks a kind (bar, sheet, ask, float, dialog, popup, menu, palette), and the kinds have the order. Two of
     one kind go by name, so the order never depends on which file loads first.
   - Rejected: a number per layer. Picking one means reading every other layer's.
2. **`openDlg`, `drawDlg` and `closeDlg` in `ui/popup.ts` are the only way into the dialog element.**
   - Rejected: a file of its own. `popup.ts` already holds the dialogs' shared header and what closes a popup.
3. **One dialog is open at a time: the open one stays, and another does not open over it.**
   - Most dialogs did so already. The confirm and cancel questions replaced the open one, and what was typed in it was
     lost.
   - The screenshot view may open anew over itself, as before.
   - Rejected: a stack of dialogs. Nothing in the app needs one over another.
4. **Ctrl/Cmd+W closes the top layer, exactly as Escape does** (the user's choice; changes T-0323).
   - The colour picker counted as a part of Settings, and the resource popover was not counted at all.
   - Closing Settings with its button still takes an open picker with it.
5. **Back closes the top layer that covers the screen; Forward waits for it; what hangs on the screen closes and the step goes on.**
   - Covering: Settings, a question inside it, a dialog, the palette. Hanging: popovers, lists, menus.
   - Before, only some dialogs did this; behind the others the screen moved unseen. A question over Settings now
     closes before Settings.
   - The find bar stays, as it belongs to its screen.
6. **Escape closes a context menu before the dialog or popover under it.**
   - The menu is drawn on top, so it is the top layer.
