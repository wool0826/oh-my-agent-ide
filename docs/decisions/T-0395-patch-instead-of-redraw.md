# T-0395: Patching drawn panels instead of replacing them

1. **Panels are patched, not replaced: one DOM patcher (`src/renderer/ui/patch.ts`) for every panel that a state push draws.**
   - Follows T-0381 (the board's keyed cards) and changes 140 and 216: the patcher generalizes `patchCards` and takes
     over `skipSameHtml`, so the nine panels it covered (sidebar, rail, usage rings, chat inspector, its rail, Worker
     list, Worker inspector, repository view and inspector) keep their elements without changes to their draw code.
   - Draw code still builds whole markup; only the write changed. An element whose markup is the same is left alone;
     one that changed keeps its element and gets the change; children match by `data-key`, `id`, or `data-id` with
     `data-action`, else by tag in order. Moves follow the longest run already in order, so few elements move.
   - Rejected: a keyed patch per panel (F1, F5, F9, F10, F11, F16 each with its own key logic). One patcher fixes them
     all with less code and the same rules in one place (`shared/keyedList.ts`, unit tested).

2. **What the app or the user put on an element by hand lasts until the markup changes it; after a click or a key, the markup wins.**
   - Without a user action the patch is three-way (last markup, new markup, element now), so a handler's mark
     (an open menu's row, `aria-expanded`) is kept while the draw does not change it, as `skipSameHtml` kept it.
   - After an action the patch is two-way, as the whole draw of decision 140 was, but elements are kept (F7). Classes
     and attributes the app manages itself (the glide pill, scrollbar, `.swap`, `.entering`, `style`, tooltips'
     `aria-describedby`, `details[open]`) are kept in both modes.
   - An element the app keeps in a drawn part by itself carries `data-own` (the thread's jump button): a patch leaves it.

3. **Threads patch only the pieces that changed or that the user acted in.**
   - A click that ends a text selection and keys that copy, select or move no longer count (F6). The Worker log and the
     side question are drawn as pieces too (F4, F14, F21); a status line has its own key, so its dots keep their beat.
   - The side question follows its end only when the reader is there, not whenever it is busy (F14).

4. **Relative times are ticked as text (`agoHtml`/`tickAges`).**
   - Marked with `data-ago`/`data-at` and rewritten every minute and on window focus; the focus no longer draws every
     panel (F19). The minute tick still patches the sidebar, the Worker list and the board, for what time itself changes
     there (stalled Workers, today's done tasks), only while the window shows (F3, F29).

5. **A usage reading patches the Settings account cards only (`shared/settingsKey.ts`).**
   - The sheet is drawn again only when what it shows as a whole changes (an account added, renamed, switched off).
     Meters, limits and read errors patch their card (F12).

6. **A view's entrance plays only while `.entering` is on it (`revealView`).**
   - It was tied to an element appearing under a shown view, so a redraw replayed it (A1). The look on a view switch is
     the same.
