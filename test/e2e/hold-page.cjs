// Loaded into the app's main process by one flow (crash.e2e.mjs, T-0857) with NODE_OPTIONS=--require: a page that hangs
// at start. The page's script never comes in the first app: OMA_E2E_HOLD names the file that app writes its pid to.
if (process.type === 'browser') {
  const fs = require('node:fs');
  // Electron's own module answers to the name only once the app's script starts (see still.cjs).
  setImmediate(() => {
    require('electron').app.on('browser-window-created', (_e, win) => {
      // Settled as the window is made: a first app too slow to ask for the script must not leave the hold to the second.
      if (fs.existsSync(process.env.OMA_E2E_HOLD)) return;
      fs.writeFileSync(process.env.OMA_E2E_HOLD, String(process.pid));
      win.webContents.session.webRequest.onBeforeRequest({ urls: ['file://*/*'] }, (d, done) => { if (!d.url.endsWith('/renderer/app.js')) done({}); });
    });
  });
}
