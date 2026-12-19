# T-0511: Dispatcher tools app_build_status and capture_app_screen

1. **build.mjs embeds the commit, its subject, a dirty flag and the build time in the main bundle (`__OMA_BUILD__`).**
   - `npm run build`, `dist:win` and the in-app build of main (T-0491) all run build.mjs, so one place covers the
     three. A build with no git (or before this) falls back to a main build's packaged `omaCommit`; else "unknown".
   - Rejected: a `build-info.json` beside `dist/main.mjs` (a file that can go stale apart from the code it describes).

2. **app_build_status reads main from a registered clone of the app's own repository, fetched first, and else from GitHub's public compare API.**
   - The clone is the repository whose remote is `wool0826/oh-my-agent-ide`; its fetch never prompts for credentials,
     and a failed one still answers, marked "as of its last fetch". GitHub is the update check's anonymous API
     (T-0491), used when there is no clone or it lacks the build's commit; it lists at most 250 commits, so the count
     is its `ahead_by` and main's head is read on its own past that.
   - A commit's task is the one whose PR is that number in the app's repository, never another repository's.
   - Between them: main's commits the build lacks, newest first (up to 40 lines), each with its PR's task when the
     board has one. Rebuild is Yes (commits merged since), No, Maybe (built off main, nothing on main it lacks), or
     Unknown (no commit recorded, main not readable). A dirty build says so.

3. **capture_app_screen captures only the app window's page and asks the page for a fixed report; main keeps an allow-list of it (shared/appScreen.ts).**
   - The picture is `webContents.capturePage()` (the page only, never the desktop or another window), saved under
     `<home>/captures` (the Dispatcher's own folder, so it can Read it); the 10 newest are kept. A minimized or hidden
     window gives no picture and is not shown for it: the tool changes nothing.
   - The state: view, Worker, its tab and task, pair, selections, inspector tab, Settings' pane, theme, page size,
     each layout column's box, open dialogs and menus (by id and class: a title can hold an account or a name the
     user typed), and the stored layout keys (`oma.insW`, `oma.viewW`, …). No text on the page, no input's value, no
     setting's value and no other stored key goes out.
   - Rejected: an IPC round trip for the state (a fixed `executeJavaScript` read of `window.omaUiSnapshot()` needs no
     new channel) and the window's own frame via the desktop capturer (it can show other windows).
