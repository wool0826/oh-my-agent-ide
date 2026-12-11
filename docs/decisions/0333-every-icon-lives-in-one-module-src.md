333. **Every icon lives in one module, `src/shared/icons.ts`, and the window puts its sprite at the start of the page before anything draws** (T-0249, step 1 of the pack A swap).
   - Before: a hand-kept `<svg><defs>` block in `index.html`, with one id (`s-term`) twice, of which only the first ever drew. The module keeps that first one.
   - The ids stay (`s-*`, `e-*`, `g-*`), so `sym(id)`, `ic()` and `<use href="#id">` are unchanged. `src/renderer/ui/sprite.ts` is the entry's first import, so the sprite is in the page before any screen draws.
   - `test/icons.test.ts` fails on an id a screen names that the pack lacks, on an event or status glyph without its icon, and on an icon no screen draws.
   - This step moves the art as it is (no visual change); pack A replaces it in the next steps.
