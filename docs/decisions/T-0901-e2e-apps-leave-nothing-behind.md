# T-0901: Apps of the e2e tests leave no tray icon and no process

The user found twelve extra icons of the app in the tray. Each was a live test app that had started itself again hours
before: its parent was gone, its profile in the temp folder. The choices below were not the user's.

1. **An e2e launch never makes a real tray icon: the app gets a `Tray` that writes its tooltip to the launch's log.**
   - `test/e2e/no-dialogs.cjs`, which every launch loads, gives the app's `import … from 'electron'` a module with all of
     Electron's exports but that one. The app's own code runs unchanged, `hasTray()` included, and a flow reads
     `e2e: tray: …` from `app.printed()`.
   - Rejected: a switch in `src/main/tray.ts` (the app would know about its tests); destroying the icon at the end (a killed
     app cannot).

2. **`app.relaunch()` does nothing in every e2e launch, not only in a shared app (changes T-0897).**
   - After repeated errors the app starts itself again (`crash.ts`). The new process is no child of the test's, so
     nothing ended it.

3. **Every app holds an IPC channel to the process that started it and ends when that is gone.**
   - T-0897 had this for shared apps. On Windows a killed test process took its own apps along before, too; on macOS and
     Linux nothing did.

4. **A packaged app (`OMA_E2E_APP`) keeps its real icon**: it takes no `NODE_OPTIONS`.
