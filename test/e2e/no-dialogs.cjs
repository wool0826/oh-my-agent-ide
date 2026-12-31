// Loaded into the app's main process for every e2e launch with NODE_OPTIONS=--require (test/e2e/harness.mjs).
// An error box is a native window on the desktop of whoever runs the tests, and it holds the main process until
// someone clicks it: here its title and text go to stderr (the launch's electron.log) instead.
if (process.type === 'browser') {
  // How long the app's main thread stood still, in the launch's log: for a start that hangs (T-0857, hungStart.mjs).
  let last = process.hrtime.bigint();
  setInterval(() => {
    const now = process.hrtime.bigint();
    const ms = Number((now - last) / 1_000_000n);
    if (ms > 2000) process.stderr.write(`e2e: the main thread stood still for ${ms} ms\n`);
    last = now;
  }, 250).unref();
  // Electron's own module answers to the name only once the app's script starts (see still.cjs).
  setImmediate(() => {
    const { dialog } = require('electron');
    dialog.showErrorBox = (title, content) => { process.stderr.write(`e2e: error box suppressed: ${title}\n${content}\n`); };
    // Nor a window: the tests drive the pages through the debugging port. One the app shows (the quick box, the
    // window a Telegram press or a second launch brings up, one a test shows to maximize it) is fully transparent, so
    // clicks go through it, has no taskbar button and never takes the focus. The screen comparison keeps its window
    // drawn as it is, off the screen (still.cjs).
    require('electron').app.on('browser-window-created', (_e, win) => {
      if (!process.env.OMA_E2E_OFFSCREEN) win.setOpacity(0);
      win.setSkipTaskbar(true);
      win.focus = () => {};
      win.show = () => win.showInactive();
    });
  });
}
