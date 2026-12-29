# T-0788: Temporary files of tasks and tests

The user decided that the IDE cleans up after itself, and that safety goes before space. The choices below were not the user's.

1. **A test run has one temp folder, and everything it makes is in it.**
   - `test/ownTemp.mjs` points `TEMP`, `TMP` and `TMPDIR` at `oma-test-<pid>-XXXXXX`, so the tests' own `os.tmpdir()` folders, the app under test and git are covered without a change in some 200 files. It goes when the process ends, also after a failure.
   - The next run clears what killed runs left: that name only, older than a day, its process gone.
   - Rejected: a helper each test calls, which the next new test would forget.
2. **A Worker's workspace is looked at as a whole, a day after its last task was over.**
   - Its tasks share a folder and follow-ups use each other's files, so one open task, unmerged PR or recent turn keeps all of it. A task that can still be reopened (3 days) counts as open.
   - First look 10 minutes after the start, then every hour, from the state on disk: a task that ended while the app was closed needs no record of its own.
   - A profile or package folder with a file written in the last day waits too.
3. **Only folders with their maker's own marks go.**
   - Browser profiles (Chromium: `Local State`, `Default` and one more; Firefox: `compatibility.ini` and one more), `node_modules` written by a package manager, Python and bundler caches, electron-builder output.
   - A plain `dist`, `out` or `build` stays: nothing tells a mock-up a task made from build output. So do an Electron app's data folder and folders of unknown Workers.
4. **A profile that could hold a sign-in stays, judged by its cookies and page data.**
   - Any site but this PC's own address and Edge's start page (bing, msn) counts, also an ad's cookie. So does a cookie file that cannot be read, and passwords saved in Firefox.
   - Saved passwords in an Edge profile do not count: Edge copies the user's into each new profile by itself.
5. **A folder named anywhere in the app's records stays.**
   - Chat, tasks, decisions, bookmarks and memory are searched for its path. Packages also stay beside a result that may need them to run.
   - Nothing goes when a record cannot be read, or while the state is a restored backup.
6. **In a repository, only what git ignores goes, and only when it is clean and all its commits are on the default branch.**
   - A clone whose branch was squash-merged keeps its packages: its commits are not on the default branch.
7. **A folder is renamed first, then removed file by file.**
   - Windows refuses the rename while a file in it is open, so a folder in use stays whole. An interrupted removal goes on at the next look.
   - Not `fs.rmSync`: in Electron's Node it failed on a tree with a junction and a read-only file.
8. **Workers are told to put throw-away files in `workspaces/W-xx/tmp`.**
   - Profiles in Claude Code's scratchpad under `%TEMP%\claude` are outside the IDE's workspaces, so the app never touches them.
9. **A git clone that has settled lets go of git's output.**
   - Found by the merge queue: `taskkill /T` can miss a helper git starts at that moment (5 of 300 cancelled clones here), and the pipe it held kept `repos.test` from ending.
