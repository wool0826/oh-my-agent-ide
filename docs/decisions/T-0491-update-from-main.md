# T-0491: Updating the app from main

1. **An installed Windows build can update from main: it builds main on this computer and installs it through decision 212's path.**
   - Chosen:
     - Settings → Updates gets a Source row (Releases / main). The default stays Releases.
     - With main, the check compares the installed commit with main (anonymous GitHub API) and shows "main · N commits".
     - Update builds main in an app-owned clone (`<home>/self-build/src`), serves the build's `latest.yml` and installer on 127.0.0.1, and lets electron-updater download, verify (sha512) and install it as for a release.
   - Why: the repository has no GitHub Actions (T-0438), so a release per merge would need CI back and a version-bump commit for each merge. A local build is what the user already does by hand.
   - Rejected:
     - Building in the user's checkout (it may hold changes, and `git pull` moves it).
     - Running the installer from our own code (it would redo the hand-off, the elevation and the checks electron-updater already does).
     - Building in the background without a click (minutes of CPU while Workers run).
2. **A main build's version is `<major>.<minor>.<main's commit count>`, and its commit goes into the packaged package.json (`omaCommit`).**
   - The count only grows along main, so each build is newer than the last and than the release it follows (1.0.0 → 1.0.477), and the next minor release is newer again.
   - The version is stamped with `-c.extraMetadata.version` at build time; package.json in the repository keeps its version.
   - Rejected: a pre-release such as `1.0.1-main.477` (electron-updater then looks for a channel file other than `latest.yml`, and a later 1.0.1 release would be older than the builds before it in practice).
3. **Update installs once nothing is working; it never cuts a Worker's turn.**
   - The click arms the install. It runs as soon as decision 212's `mayApply` holds (no Worker starting, running or waiting, no queued task, no Dispatcher turn).
   - The quit is the normal one (before-quit stops Workers and sessions and writes state), then the installer runs silently and starts the new version (`--force-run`).
   - Rejected: asking to restart with Workers running (a turn cut mid-tool is not "nothing lost").
4. **A failed build changes nothing installed; rollback is the previous installer kept beside the clone.**
   - The row says which step failed and opens `build.log`; Update tries again. The two newest built installers are kept in `<home>/self-build/installers/`.
5. **The installer asks a running app to quit before it replaces the files (`build/installer.nsh`).**
   - When run by hand, after the stock "app is running" OK, it starts the app with `--quit-for-update`. The running app gets it as its second-instance event and quits cleanly; the installer waits up to 60 s.
   - After an in-app update it only waits, since the app is already quitting. An app still there after that (an older version that ignores the flag) gets the stock forced close.
   - Why: the stock check kills the app about a second after asking, even on the updater's own path, so before-quit never ran ("the last run ended without quitting").
