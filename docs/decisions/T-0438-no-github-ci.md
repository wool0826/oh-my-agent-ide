# T-0438: No CI on GitHub for this repository

1. **The CI workflow is removed; the release workflow stays, without its pull-request trigger.**
   - Chosen: `.github/workflows/ci.yml` (check, e2e shards, visual on every PR and push to main) is deleted.
     `release.yml` builds installers on a `v*` tag or by hand, so it is kept; its dry run on a PR that changed it is
     dropped, so no PR gets a check from GitHub.
   - Rejected: keeping `release.yml`'s PR trigger (a check on some PRs only, in a repository with no CI).

2. **A PR with no checks has nothing to wait for; the app's CI handling stays for other repositories.**
   - Chosen: the merge rules already treat no checks as ready (`prMerge.canMerge`, the merge queue merges at once, and
     after taking the base in it waits for checks only when the old head had some). The Worker's merge-policy line and
     the Dispatcher's `set_merge_policy` reply now say a PR with no checks merges once the local tests and build pass.
   - Why: the app manages other repositories that may still run CI; the CI failure hand-back, main's baseline (T-0424)
     and waivers keep working there and stay quiet here (no runs to read).
   - Away mode now lets a Worker merge its own PR with no checks too (before: only with CI green), so a PR here does
     not wait for the user's return.
   - Kept: a PR the queue updated whose old head had checks waits 3 minutes for them, then leaves as timed out. Only a
     PR whose checks ran before this change meets it, once; put back in the queue, it merges.
   - Rejected: removing the CI code paths from the app; merging after those 3 minutes with no checks (a slow CI start
     elsewhere would merge unchecked).

3. **Local checks are the only gate.**
   - Chosen: CLAUDE.md says to run typecheck, lint, unit tests and e2e before committing, as before; the merge queue's
     local screen comparison (T-0427) replaces the CI `visual` job for PRs touching the UI.
