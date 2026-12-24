# T-0586: The stylesheet as one file per screen area

1. **`src/renderer/styles.css` is 29 files in `src/renderer/styles/`, each a run of the old file in its old order.**
   - In load order: `base`, `layout`, `sidebar`, `toolbar`, `chat`, `inspector`, `files`, `cards`, `lists`,
     `settings`, `mascot`, `popups`, `themes`, `controls`, `worker`, `motion`, `features`, `decisions`,
     `refinements`, `board`, `monitor`, `today`, `bots`, `tray`, `dock`, `voice`, `terminal`, `tip`, `runcard`.
   - No rule was moved past another: every file is one contiguous slice, cut where a group comment starts. Only a
     header comment was added to each.
   - Why: the cascade stays the same by construction, with no reasoning about which rules could meet on one element.
   - Rejected: gathering each area's later rules into its file (the second half of the old file is in the order the
     features came, and moving a rule up past rules of equal specificity can change which one wins).

2. **Rules that sit away from their area stay where they were, and their file says so.**
   - `features.css` (the `---------- … ----------` sections) and `refinements.css` hold rules of several areas; a
     few short runs stay at the end of a neighbour (`bots.css`: the view tabs as icons; `tray.css`: the error line
     and `.sr-only`; `runcard.css`: the task id chip; `files.css`: a decision card's box and the card flash). Each header names them.
   - New rules never go into `features.css` or `refinements.css`: they go into their area's file. A rule that has to
     win over a later file is put in that later file with a comment.

3. **The page still loads one sheet: the build joins the files in the order of `styles/index.css`.**
   - `index.css` holds only `@import "<name>.css";` lines; `scripts/stylesheet.mjs` reads them and `build.mjs` writes
     `dist/renderer/styles.css`. A file the index leaves out or names twice stops the build
     (`test/stylesheet.test.ts`).
   - Why: `index.html`, the packaged app, the e2e and visual runs load the same `styles.css` as before, and the
     order is one list in one place.
   - Rejected: a `<link>` per file in `index.html` (29 requests, and the order held in markup that other tasks edit);
     esbuild's CSS bundling (it prints the rules again in its own form, so the output could not be compared).
   - Comments in the code that say `styles.css` mean this joined sheet and were left as they are.

4. **Proof: the rule list of the joined sheet equals the old file's, in order.**
   - A script strips comments, then lists every rule with its at-rule path, selector and declarations: 2,965 rules
     before and after, none different in place, and the text without comments is the same character for character
     (308,440). The visual baselines pass with none updated.

5. **A sheet runs the e2e files of its screens besides the three that measure every view (follows T-0570).**
   - Every `.css` still runs `access`, `layout` and `popups` with the smoke files: they measure controls, menus and
     icons on every view, so no sheet is safe without them. `SHEETS` in `test/e2e/areas.mjs` adds the files of an
     area's screens (`board.css` runs `board`, `voice.css` runs `voice`).
   - The shared sheets (`base`, `layout`, `controls`, `popups`, `motion`, `tip`, `index`) run those three alone, as
     `styles.css` did; the unit test lists them, so a new file is given its e2e files on purpose.
   - `scripts/stylesheet.mjs` runs everything, as `build.mjs` does.

6. **The token check names a sheet by its path below `src/renderer/` (`styles/chat.css`).**
   - Its allow-list entries moved to the file that holds each rule; the overlap parts of T-0427 (`css:<file>#<group>`)
     now tell areas apart by file as well as by group.
