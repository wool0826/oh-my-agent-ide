# T-0435: the mascot

Built from the plan the user approved in T-0432 (six PRs). These are the choices the plan left open.

1. **Pack checks return codes, and only some of them stop an import.**
   - `src/shared/mascot.ts` returns `{ code, file, vars, warn }`; the window words each code from i18n, so main never
     builds a user-visible sentence.
   - A blank frame, a wrong sheet or strip size, a missing file, no alpha, no licence file or a pack over the limits stops
     it. Paint in unused cells, paint at a cell's edge and feet off the baseline are warnings: the art still plays.
   - Rejected: refusing on every finding. Image AIs rarely land the baseline to the pixel, and a pack that plays a
     little off is better than none.
2. **The sheet may be wider or taller than the template, in whole cells.**
   - The art template is 8 × 9 cells, but a pack with fewer states or more columns is fine as long as every row it names
     fits. The error names the size it expected.
3. **Worried means a Worker stopped by an error in the last 10 minutes that the user has not looked at since.**
   - The same rule as the sidebar's "Stopped with an error" (`lastFailed`), limited to fresh ones, so an old failure does
     not keep the mascot worried all day. A lost session (`error`) stays until it is seen.
   - Clicking the mascot counts as seeing it.
4. **The art template lives in `docs/mascot/`.**
   - `ART-SPEC.md` (in English, for image AIs), the JSON Schema, a filled example and the grid templates (SVG and PNG).
     A unit test checks that the example passes the same rules the app uses.
5. **Import picks a zip or a folder's `mascot.json` in one file dialog.**
   - On Windows and Linux one dialog cannot take both a file and a folder, so picking the manifest stands for its
     folder. Rejected: two import buttons.
   - Zips are read with `fflate` (MIT, no dependencies): entry paths are checked and the sizes summed before anything is
     inflated. A zip of the folder itself (one top folder) works too.
6. **Packs are checked once and the result kept until an import or a removal.**
   - The pixel checks read the whole sheet; doing them on each `mascot:list` would cost a decode per pack each time
     Settings opens. A replaced pack gets a new `rev`, which the window puts in its URLs.
7. **`oma-mascot://<id>/<file>` serves only files a checked manifest names.**
   - Not the licence, not stray files, not a pack whose checks failed. The id `placeholder` is reserved for the
     built-in pack, which ships under `assets/mascot/placeholder/` and is copied to `dist/mascot/` by `build.mjs`.
