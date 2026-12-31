// Loaded into the app's main process by one flow (crash.e2e.mjs, T-0857) with NODE_OPTIONS=--require: a page that hangs
// at start. The page's script never comes, the first time only: OMA_E2E_HOLD names the file that says it was done.
if (process.type === 'browser') {
  const fs = require('node:fs');
  // Electron's own module answers to the name only once the app's script starts (see still.cjs).
  setImmediate(() => {
    require('electron').app.on('browser-window-created', (_e, win) => {
      win.webContents.session.webRequest.onBeforeRequest({ urls: ['file://*/*'] }, (d, done) => {
        if (!d.url.endsWith('/renderer/app.js') || fs.existsSync(process.env.OMA_E2E_HOLD)) { done({}); return; }
        fs.writeFileSync(process.env.OMA_E2E_HOLD, String(process.pid));
      });
    });
  });
}
