# T-0566: the update check and app_build_status read main in one place

1. **The update check reads main where app_build_status does: a registered clone of the app's repository, else GitHub.**
   - `main/buildStatus.ts readMain` is the one reading; `shared/buildStatus.ts updateCheckOf` turns it into behind,
     current or failed. The check used GitHub's anonymous API only, which answers 404 for a private repository, and
     took that for "nothing newer", while app_build_status fetched the clone and saw the new commits.
   - The build's commit is the one app_build_status shows (embedded by build.mjs, else the packaged `omaCommit`).
   - Rejected: an authenticated GitHub call (`gh api`) as a third reading. The source is main by default only where
     the clone is registered, and the build itself needs git access to the repository anyway.

2. **A check that failed is a failure, never "already newest".**
   - The reason (GitHub's status, unreachable, a clone that could not fetch and shows nothing new) is kept, logged and
     said by update_app; what an earlier check found stays on the row.
   - The window shows a failed check as before (no row, no chip): the look of the update UI was out of scope.

3. **update_app looks at main again when the row already says main is ahead.**
   - Its card then names the commit count as of now, not as of the last 6-hourly check.
