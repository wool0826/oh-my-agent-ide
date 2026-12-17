# T-0415: Tests use a temp IDE home

1. **`OMA_HOME` is the default home when set; the unit runner sets it to a temp folder.**
   - Unit tests pointed `OMA_DATA_DIR` (settings) at temp folders but left the home at its default, `~/oh-my-agent-ide`, so `log()` from `test/update.test.ts` and `test/codexSession.test.ts` wrote into the user's real `data/app.log` on every `npm test`.
   - `test/setup.mjs` (`node --test --import`) gives each test process its own temp folder with `home` and `settings` in it, sets `OMA_HOME` and `OMA_DATA_DIR` to them, and removes it on exit. One folder per process, not per run, because test files run in parallel; `OMA_DATA_DIR` is always replaced so a developer's own setting never reaches a test.
   - `OMA_HOME` replaces only the default (`DEFAULTS.home`), not a home a test's settings name, so the many tests that give their own home are unchanged.
   - Rejected: per-test fixes in the two noisy tests. The next test that logs or saves without a home would leak again.
2. **`paths()` refuses the real home under the test runner.**
   - With `NODE_TEST_CONTEXT` set and the home equal to `~/oh-my-agent-ide`, it prints why, sets a failing exit code and throws, so a test run without the setup fails instead of writing. The check is `shared/testHome.ts`.
   - The e2e harness drops `NODE_TEST_CONTEXT` from the app's env, so the guard never runs inside the app.
   - Only the default location is guarded; a real home moved elsewhere in settings is not reachable from tests, whose settings folder is a temp one.
3. **The user's existing log lines stay.** The fake lines already in the real `app.log` are reported, not removed.
