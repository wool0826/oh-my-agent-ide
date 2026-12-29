# T-0760: Editing the app's UI values in Settings

1. **The list of values is one table, `src/shared/uiValues.ts`.**
   - Name, group, range, default, token and the part of the example it changes are in one row of it. The editor, the
     stored settings, the CSS the windows get and the tests all read that table.
   - `--read-share` (78%), `--card-max` (560px) and `--row-pad` (10px) became tokens for it. `--row-pad` is a value of its
     own: 간격 배율 does not scale it, or two sliders would move one number.
2. **The example is the app's own page in a frame.**
   - `index.html` is written into an empty frame with `example.js` in place of `app.js`: the same markup, stylesheet and
     draw functions, with a sample state. A second copy of any of them would drift from the app.
   - Its `window.ide` answers nothing (`example/bridge.ts`) and presses, keys and drops end before a listener, so no
     control in it acts. Scrolling works.
   - The sample texts are in `example/sample.ts`, in both languages: they are data of the example, not words of the UI.
3. **Numbers are stored as what differs from the default, in `settings.uiValues`.**
   - A value nobody changed follows a new default after an update. Unknown and out-of-range entries go when settings load.
   - Font size stays in its own setting and the panel widths where dragging stores them, so there is one stored value each.
4. **Colours go into a custom theme made for it, "<name> · UI".**
   - The copy takes the place of the theme it was made from. The user's own themes never change, also not when one is in
     use; changing that one in place could not be undone by a reset.
   - Editing the accent also moves its other shades and the user's bubble, as in the theme editor.
   - With 20 custom themes already there is no room for the copy: nothing is applied and an error says so.
5. **Reset puts the values and the themes back and deletes nothing.**
   - The "· UI" copy stays among the custom themes. A theme of the user's own whose text cannot be read is swapped for the
     built-in one of the same look, or the recovery key would not recover.
6. **Ctrl+Alt+0 (Cmd+Option+0) is caught in the main process.**
   - It is heard before the page, in every window, and is free: Ctrl+0 resets the zoom and does not take Alt. What AltGr types stays typed.
   - Reset is one press with no question; the toast has "되돌리기".
7. **After unreadable colours, only "유지" keeps the change.**
   - The countdown is in the main process, so it also ends when the page is unusable or closed. The toast's ✕ takes the
     change back at once.
   - Another change or a reset during the countdown does not keep the first one: undoing then goes back to before both.
     Colours that were kept do not count down again when only a number changes.
   - An open editor follows what goes back; what was edited in it stays.
   - Quitting during the countdown takes the change back, the panel widths too (the window keeps the old ones until then).
8. **A "· UI" copy whose source theme was deleted is a theme of its own.**
   - Its colours are nowhere else, so an edit makes a new copy over it. Only a reset leaves it for the built-in theme.
