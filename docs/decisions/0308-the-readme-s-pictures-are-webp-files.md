308. **The README's pictures are WebP files drawn by `npm run readme:shots` with fake agents and made-up data, dark theme, on Windows** (T-0209).
   - Chosen: `test/e2e/readme-shots.mjs` uses the e2e harness but is not `*.e2e.mjs`, so `npm run e2e` and CI leave it out; it compares nothing and only redraws `docs/images/`. WebP at quality 86 keeps 14 pictures near 430 KB in all. Lines with `@fake` and the fake-agents chip are hidden so no local path shows.
   - Why: the pictures can be redrawn after each release without a real account, and the repository stays small.
   - Rejected: PNG (several times larger), running it in CI (pictures change with every UI tweak and would need review anyway), light-theme and macOS copies (the README was dark-only; no Mac here).
