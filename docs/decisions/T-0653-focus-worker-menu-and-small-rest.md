# T-0653: Focus after a control goes, click sizes, scroll bars, the Worker menu and small UI fixes

1. **A control that goes away names where the focus goes next.**
   - `focusFirst(...)` in `src/renderer/ui/layer.ts` takes selectors in order and focuses the first one on screen: the
     button that opened a form, the next row of a list, else the composer. Each place that removes its own control calls it.
   - Rejected: one global rule that catches a lost focus. It cannot know what the user would do next.
2. **A Worker has one menu, opened by one key handler.**
   - `openRowMenu` in `src/renderer/ui/ctxmenu.ts` serves the sidebar, the Workers list and running cards of the board.
     Shift+F10 is `rowMenuKey`, called once in `windowKeys`; the three copies of it in `app.ts` and `keys.ts` are gone.
   - A done card keeps the menu of its result: it is about the task, not the Worker.
3. **With a Worker's folder gone, the ways into it are off, not hidden.**
   - The open button says why in its tooltip, and its ⋯ stays: the path and the branch can still be copied. The folder is
     looked for once for each state of the Worker and its task, not with every draw.
4. **A text field's menu is Cut, Copy and Paste, drawn as the app's own menu.**
   - The commands run in the main process on the field with the focus, since a page may not read the clipboard. The focus
     stays in the field: moving it out would save what is half typed (a token, a name). So the arrows mark an item
     (`fieldMenuKeys`) instead of focusing it.
   - Rejected: Electron's native menu, which looks like no other menu here. Undo and Select all are left to their keys.
5. **A PR is written "PR #158" wherever it stands alone; ↗ marks only other links.**
   - Not in the merge queue and in a Worker's own list of PRs: there the column says it is a PR. A number typed as a
     mention stays as typed.
6. **A dialog gives its first control the focus without its tooltip.**
   - `quietly` in `src/renderer/ui/tip.ts`, used where dialogs and layers place the focus. Tab still shows it.
7. **Scroll bars get their own gutter, taken from the padding.**
   - The bar is 8px, so the right padding is 8px less and nothing moves when a list begins to scroll.
8. **Memory search marks the words it searched for.**
   - The split into words is `src/shared/searchWords.ts` for both the search and the marks; `matchParts` (decision 356's prompt
     history) now takes several words.
