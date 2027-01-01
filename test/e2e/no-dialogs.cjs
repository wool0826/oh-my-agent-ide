// Loaded into the app's main process for every e2e launch with NODE_OPTIONS=--require (test/e2e/harness.mjs).
// An error box is a native window on the desktop of whoever runs the tests, and it holds the main process until
// someone clicks it: here its title and text go to stderr (the launch's electron.log) instead. Nor does a launch put an
// icon in the tray or outlive the tests (T-0901).
if (process.type === 'browser') {
  // The tray is the user's, and an app the tests kill cannot take its icon away. So the app gets a Tray that is none: it
  // says in the log what the icon would say. Electron's own export cannot be replaced, so the app's import of it gives a
  // module with everything of Electron's but that one.
  globalThis.__e2eTray = class Tray extends require('node:events') {
    constructor(image) {
      super();
      if (image.isEmpty()) throw new Error('The tray icon has no picture.');
    }
    setToolTip(text) { process.stderr.write(`e2e: tray: ${text.replaceAll('\n', ' | ')}\n`); }
    setContextMenu() {}
  };
  const ELECTRON = 'e2e:electron';
  require('node:module').registerHooks({
    resolve: (name, context, next) => (name === 'electron' && context.parentURL?.startsWith('file:') && context.conditions.includes('import') ? { url: ELECTRON, shortCircuit: true } : next(name, context)),
    load: (url, context, next) => (url === ELECTRON ? { format: 'module', shortCircuit: true, source: "export * from 'electron'; export { default } from 'electron'; export const Tray = globalThis.__e2eTray;" } : next(url, context)),
  });
  // Whoever ran the tests is gone, killed perhaps: nobody else would end this app.
  process.on('disconnect', () => require('electron').app.exit(1));

  // How long the app's main thread stood still, in the launch's log: for a start that hangs (T-0857, hungStart.mjs).
  let last = process.hrtime.bigint();
  setInterval(() => {
    const now = process.hrtime.bigint();
    const ms = Number((now - last) / 1_000_000n);
    if (ms > 2000) process.stderr.write(`e2e: the main thread stood still for ${ms} ms\n`);
    last = now;
  }, 250).unref();
  // Whether the next window is the app's main one: the first of an app, and of each run of one that several flows use.
  let first = true;
  let ready = false;
  const prepare = () => {
    if (ready) return;
    ready = true;
    const { app, dialog } = require('electron');
    // An app that gives up on itself (crash.ts) would come back as a process no test knows of, and stay for hours.
    app.relaunch = () => { process.stderr.write('e2e: not started again\n'); };
    dialog.showErrorBox = (title, content) => { process.stderr.write(`e2e: error box suppressed: ${title}\n${content}\n`); };
    // Nor a window: the tests drive the pages through the debugging port. One the app shows (the quick box, the
    // window a Telegram press or a second launch brings up, one a test shows to maximize it) is fully transparent, so
    // clicks go through it, has no taskbar button and never takes the focus.
    app.on('browser-window-created', (_e, win) => {
      win.setOpacity(0);
      win.setSkipTaskbar(true);
      win.focus = () => {};
      win.show = () => win.showInactive();
      const main = first;
      first = false;
      if (!main || !process.env.OMA_E2E_PARKED) return;
      // The app's main window is parked: shown far off the screen, where it draws every frame (T-0896). Not one that
      // Windows may make the active one when the user closes theirs, or list under Alt+Tab.
      win.setFocusable(false);
      // After the app has put the new window where the last run left it (windowPlace.ts), which is on the screen.
      setImmediate(() => {
        if (win.isDestroyed()) return;
        win.setPosition(-20000, 0);
        if (!win.isVisible()) win.showInactive();
      });
    });
  };
  // Electron's own module answers to the name only once the app's script starts. An app that several flows use says itself
  // when a run begins (sharedApp.cjs): what is put in here must be there before it notes what is not the app's.
  setImmediate(prepare);
  process.on('e2e-run', () => { prepare(); first = true; });
}
