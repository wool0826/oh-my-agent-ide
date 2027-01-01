// Loaded into the main process of an app that several e2e flows use one after the other (T-0897, harness.mjs), with
// NODE_OPTIONS=--require. Electron, its GPU and its network process stay; between two flows everything the app made is ended
// and its own main script (dist/main.mjs) is loaded once more as a new module, on the next flow's data folder and
// environment. So each flow gets a start of the app as in an app of its own: no state of the app's is put back piece by
// piece, and no line of the app knows about it. This is the one place that knows what a run leaves in the process.
//
// A run that is over must not go on in the background: what it does later (a timer, a program, a request) is known by its
// async context, and comes to nothing.
if (process.type === 'browser') {
  const { AsyncLocalStorage } = require('node:async_hooks');
  const childProcess = require('node:child_process');
  const net = require('node:net');
  const { registerHooks } = require('node:module');
  const { promisify } = require('node:util');

  const MAIN = process.env.OMA_E2E_SHARED;
  delete process.env.OMA_E2E_SHARED;
  const runs = new AsyncLocalStorage();
  /** The run the app is in: whether it is over, and what ends with it. */
  let run = null;
  let count = 0;
  /** The run a call comes from. An event from outside (a window's, a program's) has none: it is for the run there is now. */
  const mine = () => runs.getStore() ?? run;
  const never = new Promise(() => {});
  /** Electron's own timers and requests, which the run's go through. */
  let real = null;
  /** Has something end with the run that makes it: at once when that run is over already (an await of its went on). */
  const endsWithRun = (f) => { const r = mine(); if (r?.over) real.setImmediate(f); else r?.undo.push(f); };
  /** Programs started as a group of their own (macOS and Linux), which the app ends as one. */
  const groups = new WeakSet();
  /** Ends a program with its run, and tells the run nothing of it. */
  const endChild = (c) => {
    for (const x of [c, c.stdin, c.stdout, c.stderr]) { x?.removeAllListeners(); x?.on('error', () => {}); }
    if (groups.has(c)) { try { process.kill(-c.pid, 'SIGKILL'); } catch { /* gone */ } }
    c.kill('SIGKILL');
  };
  /** The listeners there are before the app's first line: the others are the app's. */
  let before = null;
  const emitters = () => { const e = require('electron'); return [process, e.app, e.ipcMain, e.nativeTheme]; };
  const listeners = () => new Map(emitters().map((x) => [x, new Map(x.eventNames().map((n) => [n, new Set(x.rawListeners(n))]))]));

  /** Once, as the app's script is about to run for the first time: Electron answers and has put in its own timers by then. */
  function prepare() {
    const e = require('electron');
    real = { setTimeout, setInterval, setImmediate, clearInterval, fetch };

    // A timer of a run that is over does nothing.
    for (const name of ['setTimeout', 'setInterval', 'setImmediate']) {
      const timer = real[name];
      const own = function (fn, ...rest) {
        const r = mine();
        if (!r || typeof fn !== 'function') return timer(fn, ...rest);
        return timer(function (...a) { if (r.over) { if (name === 'setInterval') real.clearInterval(this); return undefined; } return fn.apply(this, a); }, ...rest);
      };
      // What util.promisify makes of it, too (setInterval has none).
      const wait = timer[promisify.custom];
      if (wait) own[promisify.custom] = (...a) => { const r = mine(); return wait(...a).then((v) => (r?.over ? never : v)); };
      globalThis[name] = own;
    }
    // Nor does a request: one under way is ended, and its caller hears nothing more.
    globalThis.fetch = (url, init = {}) => {
      const r = mine();
      if (!r) return real.fetch(url, init);
      if (r.over) return never;
      const signal = init.signal ? AbortSignal.any([init.signal, r.ended.signal]) : r.ended.signal;
      return real.fetch(url, { ...init, signal }).then((v) => (r.over ? never : v), (e) => { if (r.over) return never; throw e; });
    };
    const spawn = childProcess.ChildProcess.prototype.spawn;
    childProcess.ChildProcess.prototype.spawn = function (options) {
      const r = mine();
      const v = spawn.call(this, options);
      if (options.detached && process.platform !== 'win32' && this.pid) groups.add(this);
      // Its caller puts its listeners on once this has returned.
      if (r?.over) real.setImmediate(() => endChild(this));
      else if (r) { r.children.add(this); this.once('exit', () => r.children.delete(this)); }
      return v;
    };
    const listen = net.Server.prototype.listen;
    net.Server.prototype.listen = function (...a) { endsWithRun(() => { if (this.listening) this.close(); }); return listen.apply(this, a); };

    // A thread's own time limit is a timer of the run, which no longer counts then.
    process.on('worker', (w) => { endsWithRun(() => { void w.terminate(); }); });

    // An app that gives up on itself would come back as a process no test knows of.
    e.app.relaunch = () => {};
    // An app with no window and nobody who listens for that would quit between two flows.
    e.app.on('window-all-closed', () => {});
    // Only before the app is ready, so only the first run may; they are the same each time.
    const schemes = [];
    const register = e.protocol.registerSchemesAsPrivileged;
    e.protocol.registerSchemesAsPrivileged = (list) => { if (run.n > 1) return; schemes.push(...list.map((x) => x.scheme)); register.call(e.protocol, list); };
    const handle = e.ipcMain.handle;
    e.ipcMain.handle = (channel, fn) => { if (mine().over) return; handle.call(e.ipcMain, channel, fn); endsWithRun(() => e.ipcMain.removeHandler(channel)); };
    // A page that a run over already still makes (a preview whose file was just read) goes at once.
    e.app.on('web-contents-created', (_e, w) => { if (runs.getStore()?.over) real.setImmediate(() => { if (w.isDestroyed()) return; const win = e.BrowserWindow.fromWebContents(w); if (win) win.destroy(); else w.close(); }); });
    // An error of a run that is over is not the next one's: said in the log only.
    const on = process.on;
    process.on = process.addListener = function (name, fn) {
      if (name !== 'uncaughtException' && name !== 'unhandledRejection') return on.call(this, name, fn);
      return on.call(this, name, (err, ...a) => { if (runs.getStore()?.over) process.stderr.write(`e2e: an error of a flow that is over: ${err?.stack ?? err}
`); else fn(err, ...a); });
    };
    // A session other than the window's own is new in each run.
    const partition = e.session.fromPartition;
    e.session.fromPartition = (name, ...a) => partition.call(e.session, run.n > 1 ? `${name}#${run.n}` : name, ...a);
    const fork = e.utilityProcess.fork;
    e.utilityProcess.fork = (...a) => { const c = fork.apply(e.utilityProcess, a); endsWithRun(() => { c.removeAllListeners(); c.kill(); }); return c; };
    for (const [type, method, end] of [[e.Tray, 'setToolTip', (x) => { if (!x.isDestroyed()) x.destroy(); }], [e.Notification, 'show', (x) => x.close()]]) {
      const was = type.prototype[method];
      type.prototype[method] = function (...a) { endsWithRun(() => end(this)); return was.apply(this, a); };
    }
    return { schemes };
  }
  let known = null;

  const start = () => {
    count++;
    run = { n: count, over: false, children: new Set(), undo: [], ended: new AbortController() };
    process.emit('e2e-run');
    return runs.run(run, () => import(`${MAIN}?run=${count}`));
  };
  globalThis.__e2eRun = () => { known = prepare(); process.emit('e2e-run'); before = listeners(); return start(); };
  registerHooks({ load: (url, context, next) => (url === MAIN ? { format: 'module', shortCircuit: true, source: 'await globalThis.__e2eRun();' } : next(url, context)) });

  /** Ends all that the run made. As a killed app does, it saves nothing and asks nobody. */
  async function end() {
    const e = require('electron');
    const r = run;
    r.over = true;
    r.ended.abort();
    for (const c of r.children) endChild(c);
    // The app's listeners go before its windows do: it quits when the last one closes.
    for (const [x, kept] of before) for (const n of x.eventNames()) for (const l of x.rawListeners(n)) if (!kept.get(n)?.has(l)) x.removeListener(n, l);
    // These answer only once the app is ready; before its first line nobody listens to them.
    e.powerMonitor.removeAllListeners();
    e.screen.removeAllListeners();
    // The page's zoom is kept for its address, not for the window.
    for (const w of e.webContents.getAllWebContents()) { try { w.setZoomLevel(0); } catch { /* it died */ } }
    for (const w of e.BrowserWindow.getAllWindows()) w.destroy();
    for (const w of e.webContents.getAllWebContents()) if (!w.isDestroyed()) w.close({ waitForBeforeUnload: false });
    for (const f of r.undo.reverse()) { try { f(); } catch (err) { process.stderr.write(`e2e: left from the last flow: ${err?.stack}\n`); } }
    const s = e.session.defaultSession;
    for (const x of known.schemes) if (s.protocol.isProtocolHandled(x)) s.protocol.unhandle(x);
    s.setPermissionRequestHandler(null);
    s.setPermissionCheckHandler(null);
    e.globalShortcut.unregisterAll();
    for (let id = 0; id < 1000; id++) if (e.powerSaveBlocker.isStarted(id)) e.powerSaveBlocker.stop(id);
    e.nativeTheme.themeSource = 'system';
    e.app.releaseSingleInstanceLock();
    process.exitCode = undefined;
    await s.clearStorageData();
  }

  let done = Promise.resolve();
  const answer = (id, job) => job.then(() => process.send({ id }), (err) => process.send({ id, error: String(err?.stack ?? err) }));
  process.on('message', ({ id, what, env }) => {
    if (what === 'end') { done = end(); void answer(id, done); return; }
    void answer(id, done.then(() => {
      const wants = new Set(Object.keys(env).map((k) => k.toUpperCase()));
      for (const k of Object.keys(process.env)) if (!wants.has(k.toUpperCase())) delete process.env[k];
      Object.assign(process.env, env);
      return start();
    }));
  });
  // Whoever ran the tests is gone: nobody else would end this app.
  process.on('disconnect', () => require('electron').app.exit(1));
}
