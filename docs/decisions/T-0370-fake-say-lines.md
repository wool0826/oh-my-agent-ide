# T-0370: fake say keeps its text, lines breaks it

1. **`@fake say` says its text as written again; the new `@fake lines` reads a written `\n` as a line break** (changes T-0367 decision 7).
   - T-0367 made `say` turn every `\n` into a line break. A Windows path in a reply (`…\refs\notes.md`) then lost its
     `\n` and the T-0366 flow failed on main: the reply no longer named `notes.md`.
   - `lines` gives the multi-line reply the diff block flow needs, and leaves every other `say` as it was.
   - Rejected: breaking only where `\n` is not inside a path (a guess; `C:\new` looks like text too), and doubling
     the backslashes of paths in the flows (every flow that says a path would have to know).
2. **The T-0340 bot flow waits for its Script tab before clicking it.**
   - Its failure on main (`No element: #bh-tabs [data-v="script"]`) was a race, not a regression: the tabs are drawn
     only once the state with the installed script reaches the page, which can come after the bot's name is shown.
