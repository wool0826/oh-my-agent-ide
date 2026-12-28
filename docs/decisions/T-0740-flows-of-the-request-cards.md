# T-0740: The flows that failed after the request cards

Eleven e2e flows failed on main after T-0694 and T-0695, which merged without their e2e run. Two defects were behind them; the
rest still checked the chat from before.

1. **The text of a task's line has a class of its own, `tl-body`.**
   - T-0694 named it `tl-t`, which is the title in a two-column list (T-0688). Its flex box broke the plain list of a narrow
     chat and put line breaks into a copy of it.
   - Rejected: a narrower selector for the same name, as the next rule for either could do it again.
2. **An answer with the app's own options is kept in its words ("Allow"), not as its key (`allow`).**
   - The same words as in the sentence beside it (`shownAnswer`). Lines saved with the key since T-0694 stay as they are.
3. **A flow that must look before the script goes on holds it with `@fake until <file>`, not with a wait.**
   - The tray flow had 4 s to see the thread before its card came. An e2e window may draw one frame a second, so its settled
     look, two frames a try, took 2 to 6 s.
   - Rejected: a longer wait, which only makes the race rarer.
4. **The flows check what the user chose in T-0690, where the look changed on purpose.**
   - One card per request over an answer in between, no header on a card with one task, merges in the card instead of lines
     (T-0695), and no line for a new Dispatcher conversation (T-0694).
   - A finished task of a local-only repository reads as finished before its branch is merged, unless another task waits for
     it: git is asked only then (T-0601). Left as it is, as asking for every task is a change of its own.
   - The count in a fold is by icon, as its rule and unit test say: two kinds with the same icon share one.
