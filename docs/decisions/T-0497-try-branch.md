# T-0497: Trying a task's branch as a preview app

1. **A task of this app's repository with a branch (or a merged PR) gets a try button on its board card and result row.**
   - The button is an icon (play). It shows a spinner while the preview builds, and pressing the spinner stops the build. While the preview runs, the icon is stop, and pressing it closes the preview.
   - "This app's repository" means one named `oh-my-agent-ide`, or one whose remote ends in `/oh-my-agent-ide`. Branches of other repositories cannot start as this app, so they get no button.
   - A merged PR is tried at its merge commit, which `gh pr view --json mergeCommit` gives (T-0455 merges by itself). When gh gives no answer, the branch tip is used.
   - Rejected: putting the button in the Worker header. The task is the thing being tried, and an archived Worker has no header.

2. **The preview is a detached worktree under `<worktrees>/<repo>/.try/<task>`, with its own data folder and home, and fake agents.**
   - The single-instance lock follows the data folder (`OMA_DATA_DIR`). The preview therefore never meets the user's running app, and never sends that app a second-instance event.
   - Only the look settings are copied: language, theme and font. No accounts, no Jira or Telegram tokens and no repositories are copied. Updates, tray, login item, quick key and sounds are off. `OMA_FAKE_AGENT=1` means no real Worker or account runs.
   - The user's sign-ins are not passed on. The `GH_*`, `GITHUB_*`, `ANTHROPIC_*`, `CLAUDE_*`, `OPENAI_*` and `CODEX_*` variables are dropped. gh and Claude get empty config folders under the preview's home. This way a repository added inside the preview cannot push or merge as the user.
   - The start fails when a preview folder is, or holds, the real data folder (`overlaps`).
   - Stopping ends the install and build process trees with `taskkill /T`. A new start of the same task waits for the old folder to be removed. When the package link cannot be removed, nothing behind it is deleted.
   - Packages are linked as a junction from a checkout with the same `package-lock.json`: the task's worktree, the clone, or another worktree. Without such a checkout they come from `npm ci`. The checkout's own Electron, run as Node, builds it, so a packaged app needs no `node` on PATH.
   - Rejected: a copy of the user's state, or running real accounts on request. A copied state would show the user's repositories, and a fake Worker started from it would make worktrees of their real clones.

3. **Closing cleans up, and so does the next launch.**
   - When the preview process exits, its folders are removed: the package link first, then `git worktree remove --force`, then the folder.
   - Quitting the app closes the open previews. What a crash leaves behind is removed at the next launch (`tries.sweep`).

4. **The preview says so: a `Preview · T-xxxx` badge in the top strip and in the window title.**
   - Only code from after this PR draws the badge. A branch made before it still runs isolated, but has no badge.
