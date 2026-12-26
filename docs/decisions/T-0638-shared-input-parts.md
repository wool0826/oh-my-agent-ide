# T-0638: One copy of the window's input parts

Step 4 of the refactoring the user approved. The user chose to align what had drifted apart: the six weaker checks for
a key of an input method get the full check, and Today's choice is one Tab stop.

1. **`segHtml` in `shared/segments.ts` draws every segmented control; `segc` in `ui/segments.ts` is the same with a hidden input.**
   - It is in `shared/` so its Tab stop has a unit test. `segc` and the glass pill moved out of `ui/settings.ts`, which
     many files imported only for them.
   - With no choice yet (a screenshot switch) the first segment is the Tab stop. Before, none was, so Tab passed it by.
   - Left out: the template tiles of a new bot. They are a radio group with a look of their own, not segments.
2. **`imeKey` in `shared/ime.ts` is the one check for a key of an input method, and a unit test refuses any other.**
   - It looks at `isComposing` and at key code 229. Every handler of the window that looked at one only has both now,
     also those outside the six (list arrows, bookmarks, the diff's keys): a second, weaker rule would drift again.
   - Left out: the main process's own key check (`main/index.ts`, Electron gives no key code) and the script put into a
     shown page (`shared/fileView.ts`), which cannot import.
3. **`following` in `shared/trayRoom.ts` says whether a thread follows its end; `shared/jump.ts` has no second copy.**
   - Two distances stay, as they were, with names: 80px, and 24px in the dock's small panels.
4. **Of the parts that looked alike, only those that do the same are shared.**
   - Shared: the state, time and stop button of a run (`ui/runState.ts`), a field's height and send button
     (`ui/field.ts`), a drag that keeps the pointer (`ui/drag.ts`), a view's header and empty state (`ui/viewParts.ts`),
     dropped and pasted files (`pastedFiles` in `shared/paste.ts`).
   - The arrows of the dock's and the board's tabs are now those of every tab list (`ui/keys.ts`); so the dock's tabs
     answer Home and End too.
   - Left out: the drags of the decision tray, the mascot, a swipe and a zoomed picture (each has its own threshold,
     momentum or axis), and the first-run setup, whose empty view has its own look.
