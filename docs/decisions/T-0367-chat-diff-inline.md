# T-0367: A reported .diff opens in its result card (mock-up T-0361, option A)

The Dispatcher picked option A of the T-0361 mock-up (the card unfolds the patch) while the user was away. These are
the choices made on the way.

1. **A `.diff` or `.patch` chip in a result card is followed by its counts and a fold button; the patch opens under the chips.**
   - The same in the chat card, the Inbox row and the Worker's Summary, since all three draw `resultParts`; each place keeps its own open state (its `key`).
   - Main reads the file once, the first time a card shows its chip (`files:diff`), with the checks of `files:preview`: an absolute local path some task reported, a file and not a link. A file over 4 MB is not read; its size stands where the counts would.
   - Rejected: B (a Diff tab in the sidebar) and C (a wide dialog with line comments), as in the T-0361 report.
2. **The card reuses the Changes tab's file cards and lines, read only.**
   - `ui/diffView.ts` now draws a line with or without its comment action, and its fold, big-file and binary parts are shared; the Changes tab draws the same HTML as before.
   - No seen boxes, comments or J/K in the chat: a review with comments stays in the Worker's Changes tab or the PR.
   - One column only: a card is narrower than `SPLIT_MIN` (900).
3. **The first file starts open, the rest folded; eight files, then a "+N files" row with Expand; an open file is 320px high at most.**
   - A file over `BIG_LINES` or a lockfile shows the Changes tab's "not shown" row with Expand.
   - The limits keep an open card within one screen (T-0361 report, 8.3).
4. **A ```diff (or `patch`) block in a message is drawn as diff lines with its counts on the bar.**
   - Each file of the block gets its path as a header row; lines are numbered from the hunk headers, and left without numbers when the block has none (`@@ @@`, or bare `+`/`-` lines).
   - A block of more than 40 lines starts folded behind a fold button on its bar; the copy button still copies the text as written (kept in a hidden `pre`).
   - A block that holds no patch is left as plain code.
5. **One parser for both: `shared/diffText.ts`.**
   - It reads git's headers (new, deleted, renamed, binary) and plain `diff -u` pairs. A hunk's counts end it, but lines a hand-written patch miscounted stay with its file; a format-patch mail's words before the first header are not read as a patch.
6. **The fold buttons are icon only, with `aria-label` and `data-tip`, not `title`.**
   - The app's tooltip is `data-tip`; `test/tip.test.ts` fails on a native `title`.
7. **The fake Dispatcher's `@fake say` reads a written `\n` as a line break**, so an e2e reply can hold a code block (`@fake write` already did).
