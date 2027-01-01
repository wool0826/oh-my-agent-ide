// Starts the built app on an empty profile with fake agents and a stand-in for gh, and drives its window over
// the Chrome DevTools Protocol. Nothing here uses an account, a model or the network.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { packagedApps } from '../../scripts/packaged.mjs';
import { ownTemp } from '../ownTemp.mjs';
import { inPart } from './parts.mjs';
import { AGAIN, PAGE_STATE, hangReport, hungAtStart, pcLoad, startTwice } from './hungStart.mjs';

// Before any folder is made: the flows' own and those of the apps they start are all in the run's (T-0788).
ownTemp();

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const electron = createRequire(import.meta.url)('electron'); // the path of the Electron executable

/**
 * What a flow starts: Electron with this checkout, or with OMA_E2E_APP the packaged app (its executable, or the
 * release folder electron-builder left it in; scripts/packaged.mjs). CI runs the terminal's flow so (T-0210). A
 * packaged app takes no NODE_OPTIONS, so an error box can show there, and its tray icon is a real one.
 */
function appCommand() {
  const want = process.env.OMA_E2E_APP;
  if (!want) return { file: electron, args: ['.'] };
  const apps = fs.existsSync(want) && fs.statSync(want).isDirectory() ? packagedApps(path.resolve(want)) : null;
  const exe = apps ? (apps.find((a) => a.arch === process.arch) ?? apps[0])?.exe : want;
  if (!exe || !fs.existsSync(exe)) throw new Error(`e2e: no packaged app at ${want} (OMA_E2E_APP). Package it first: npx electron-builder --dir`);
  return { file: exe, args: [] };
}

/**
 * The built main script of this checkout (package.json "main"), or a clear error. Started without it, Electron shows
 * a native "Error launching app" box on the desktop instead of failing, so nothing is spawned until it is there.
 */
export function builtApp(dir = root) {
  const main = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).main;
  const file = path.join(dir, main);
  if (!fs.existsSync(file)) throw new Error(`e2e: ${file} is missing. Build this checkout first: run \`node build.mjs\` in ${dir} (npm run e2e builds for you).`);
  return file;
}
/** NODE_OPTIONS for an app the tests start: no error box on the desktop and no tray icon (no-dialogs.cjs), plus a launch's own. */
const nodeOptions = (more = process.env.NODE_OPTIONS ?? '') => `--require "${path.join(here, 'no-dialogs.cjs').replaceAll('\\', '/')}" ${more}`.trim();
/** Every app holds a channel to the process that started it and ends when that is gone, however it went (no-dialogs.cjs, T-0901). */
const TIED = process.env.OMA_E2E_APP ? [] : ['ipc'];
/**
 * A window that is never shown draws about one frame a second, which a hover, a drag or an animation then waits for.
 * On Windows the tests' window is shown where nobody sees it (no-dialogs.cjs), and these keep it drawing there (T-0896).
 */
const PARKS = process.platform === 'win32';
const DRAWN = ['--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling', '--disable-features=CalculateNativeWinOcclusion'];
// Only for the pause between two looks at a condition, or between the moves of a gesture: never as the wait itself.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** How long an input (Input.*) waits for the page's answer before the flow goes on without it. */
const INPUT_ANSWER_MS = 5000;
/** A flow's own limit, so a flow that hangs still keeps what the window showed. */
const FLOW_MS = 100_000;
/** How long the app may take to open its page, and the page to draw the main window. */
const OPEN_MS = 40_000;
const START_MS = 20_000;
/** An answer the page still owes when the wait for the main window is over gets this long. */
const ANSWER_MS = 5000;
/**
 * The test's limit: two starts (a hung one is tried once more, T-0857), then the flow and its end. A start's own limits
 * can each be passed by the answers waited for at their end (four in all), and ending the app takes a few seconds.
 */
const TEST_MS = 2 * (OPEN_MS + START_MS + 4 * ANSWER_MS + 5000) + FLOW_MS + 20_000;
/** Waits in this process until `check()` is true (a file on disk, a stand-in's calls), or throws after `ms`. */
export async function waitFor(check, what, ms = 20_000) {
  for (const end = Date.now() + ms; !(await check());) {
    if (Date.now() > end) throw new Error(`${what}: not within ${ms} ms`);
    await sleep(100);
  }
}
/** How long an ended app may take to be gone before another start on its profile (T-0895: up to 16 s on a full PC). */
const GONE_MS = 40_000;
/** A promise that gives up after `ms`, so a window that no longer answers cannot hold a test. */
const within = (p, ms, what) => {
  let timer;
  return Promise.race([p, new Promise((_, j) => { timer = setTimeout(() => j(new Error(`${what}: no answer in ${ms} ms`)), ms); })]).finally(() => clearTimeout(timer));
};

/**
 * What the helpers wait on, kept by the page: the last element it got a mouseover for (the event the tooltip listens
 * to) and when, when it got its last pointer move, and how many resize events it got and the size at the last one. Put
 * in again after a reload.
 */
const PROBE = "if (!window.__e2e) { window.__e2e = { over: null, overAt: 0, movedAt: 0, resized: 0 }; addEventListener('mouseover', (e) => { __e2e.over = e.target; __e2e.overAt = performance.now(); }, true); addEventListener('pointermove', () => { __e2e.movedAt = performance.now(); }, true); addEventListener('resize', () => { __e2e.resized++; __e2e.resizedTo = innerWidth + 'x' + innerHeight; }); } return 1;";

/** Where a failed flow leaves its picture, page and logs (uploaded by CI): OMA_E2E_OUT, or test-results/e2e. */
export const failuresDir = process.env.OMA_E2E_OUT || path.join(root, 'test-results', 'e2e');
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'flow';

/** The runner's env without its test-process marker, so the app's real-home guard (src/main/paths.ts) stays off. */
function appEnv() {
  const e = { ...process.env };
  delete e.NODE_TEST_CONTEXT;
  return e;
}

/** The logs of a launch: the app's own log and what Electron printed. */
function copyLogs(home, printed, out) {
  try { fs.copyFileSync(path.join(home, 'data', 'app.log'), path.join(out, 'app.log')); } catch { /* not written */ }
  fs.writeFileSync(path.join(out, 'electron.log'), printed);
}

/**
 * The app that the flows of this process use one after the other (T-0897): sharedApp.cjs makes it as new for each.
 * Its log and the flows' folders go when it ends, as a program one of them started may still write there.
 */
let shared = null;
/** Not with a packaged app, which takes no NODE_OPTIONS, nor for a flow about the process itself. */
const sharable = ({ own = false, args = [], place = 'parked', env = {} } = {}) => !own && !args.length && place === 'parked' && !env.NODE_OPTIONS && !process.env.OMA_E2E_APP && process.env.OMA_E2E_SHARE !== '0';
/** How long the app may take to end what a flow made, or to load its script again, before it is given up for a new one. */
const AGAIN_MS = 15_000;
const askShared = (host, what, more = {}) => within(new Promise((r, j) => {
  const id = ++host.asked;
  const gone = () => j(new Error('it ended'));
  const on = (m) => { if (m.id !== id) return; host.child.off('message', on); host.child.off('exit', gone); if (m.error) j(new Error(m.error)); else r(); };
  host.child.on('message', on);
  host.child.on('exit', gone);
  host.child.send({ id, what, ...more }, (e) => { if (e) j(e); });
}), AGAIN_MS, `the shared app (${what})`);
async function removeDir(dir) {
  for (let i = 0; i < 5; i++) { try { fs.rmSync(dir, { recursive: true, force: true }); break; } catch { await sleep(300); } }
}
async function endShared() {
  const host = shared;
  shared = null;
  if (!host) return;
  // What the last flow started ends with it, not only the app.
  await host.ended?.catch(() => {});
  const { child } = host;
  if (child.exitCode === null && child.signalCode === null) { const gone = new Promise((r) => { child.once('exit', r); }); child.kill('SIGKILL'); await gone; }
  for (const d of host.dirs) await removeDir(d);
}
// Registered before the file's own hooks: its stand-in servers close with no app left on them.
after(endShared);

/** The part of the file this process runs, which the runner names (T-0896), and where it writes what each flow took. */
const PART = JSON.parse(process.env.OMA_E2E_PART || 'null');
const mine = PART ? inPart(JSON.parse(fs.readFileSync(PART.cut, 'utf8')), PART.i) : () => true;
// An app has no use for it, nor a run that a flow starts.
delete process.env.OMA_E2E_PART;
/**
 * Stands for a flow of another part, which the runner does not count. With no test at all (every flow of a part has
 * another name now) the hooks that close a file's stand-in servers would never run, and the process would not end.
 */
const elsewhere = (name) => { test(`in another part: ${name}`, () => { fs.appendFileSync(PART.done, `${JSON.stringify({ elsewhere: true })}\n`); }); };

/**
 * With --reverse (run.mjs) the flows of a file run last to first: a flow that leans on what one before it left fails then.
 */
const backwards = process.env.OMA_E2E_REVERSE ? [] : null;
const addTest = (...a) => {
  if (!backwards) { test(...a); return; }
  if (!backwards.length) queueMicrotask(() => { for (const x of backwards.splice(0).reverse()) test(...x); });
  backwards.push(a);
};

/**
 * Runs a flow against a fresh app and always stops it: one that the flows before it used and that is as new again (T-0897),
 * or with `own: true` in `opts` a process of its own, for a flow that ends the app or starts it again. After a flow that
 * failed the next one gets a new process in any case. When it fails, a picture of the window, the page's DOM and
 * the app's logs are saved under failuresDir/<flow name>, and the test output says where.
 */
export function flow(name, opts, fn) {
  if (!mine(name)) { elsewhere(name); return; }
  addTest(name, { timeout: TEST_MS }, async () => {
    const from = performance.now();
    let ok = false;
    let app;
    try {
      app = await launchIn(opts, sharable(opts));
      if (shared) shared.last = name;
    } catch (e) {
      if (e.dir) {
        const out = path.join(failuresDir, slug(name));
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, 'error.txt'), String(e.stack ?? e));
        copyLogs(e.home, e.printed, out);
        console.error(`e2e: the app's logs for "${name}" are in ${out}`);
      }
      throw e;
    }
    let late;
    try {
      await Promise.race([fn(app), new Promise((_, reject) => {
        late = setTimeout(() => reject(new Error(`The flow ran for ${FLOW_MS / 1000} s. Still waiting for: ${app.waitingFor().join(' | ') || 'no DevTools call'}`)), FLOW_MS);
      })]);
      ok = true;
    } catch (e) {
      await app.keep(path.join(failuresDir, slug(name)), e).then((out) => console.error(`e2e: what "${name}" showed is in ${out}`), (x) => console.error(`e2e: could not keep what "${name}" showed: ${x.message}`));
      throw e;
    } finally {
      clearTimeout(late);
      await app.stop();
      if (!ok) await endShared();
      if (PART) fs.appendFileSync(PART.done, `${JSON.stringify({ name, ok, ms: Math.round(performance.now() - from) })}\n`);
    }
  });
}

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
}

/**
 * A registered repository's checkout: a clone with one commit on main, whose origin is a bare repository beside
 * it, so the app's fetches and `origin/main` work without a network.
 */
function makeRepo(dir) {
  const remote = `${dir}.git`;
  fs.mkdirSync(remote, { recursive: true });
  git(remote, 'init', '-q', '--bare', '-b', 'main');
  git(path.dirname(dir), 'clone', '-q', remote, dir);
  fs.writeFileSync(path.join(dir, 'README.md'), '# Demo\n');
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=E2E', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '-m', 'Start');
  git(dir, 'branch', '-M', 'main');
  git(dir, 'push', '-q', 'origin', 'main');
}

/**
 * Launches the app. `settings` is merged over the test defaults; `repos` names repositories to create and register
 * (each at https://github.com/o/<name>), `local` the ones of them with no remote (local-only); `gh` seeds the stand-in's file (prs, issues); `env` adds to the app's environment;
 * `args` adds to Electron's command line (Chromium switches); `place: 'own'` leaves the window hidden where the app puts it,
 * for a flow about that place (else it is drawn off the screen, no-dialogs.cjs); `startMs` is how long the main window may take in
 * the first start (the flow of a hung one makes it short). A start that hangs is ended, told and tried once more on a new profile (hungStart.mjs, T-0857).
 */
export const launch = (opts) => launchIn(opts, false);
const launchIn = (opts, share) => startTwice((n) => startOnce(n === 1 ? opts : { ...opts, startMs: START_MS }, share), (line) => console.log(line));

async function startOnce(opts = {}, share = false) {
  const { settings = {}, repos = [], local = [], gh = {}, files = {}, env = {}, args = [], place = 'parked', startMs = START_MS } = opts;
  builtApp();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-e2e-'));
  const data = path.join(dir, 'data');
  const home = path.join(dir, 'home');
  fs.mkdirSync(data, { recursive: true });
  fs.mkdirSync(path.join(home, 'data'), { recursive: true });
  const ghFile = path.join(dir, 'gh.json');
  fs.writeFileSync(ghFile, JSON.stringify({ prs: {}, issues: [], calls: [], ...gh }));
  // English, so the tests read the same text everywhere. Background on with --hidden keeps the window off the screen.
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ language: 'en', home, updateCheck: false, quickKey: '', background: true, notifications: false, sound: 'none', ...settings }));
  const repoRows = repos.map((name) => {
    const p = path.join(dir, 'repos', name);
    makeRepo(p);
    if (local.includes(name)) {
      git(p, 'remote', 'remove', 'origin');
      // The merge queue commits there itself, with whatever identity git has on this PC, or none.
      git(p, 'config', 'user.name', 'E2E');
      git(p, 'config', 'user.email', 'e2e@example.invalid');
      return { name, url: p, path: p, description: 'e2e', defaultBranch: 'main', addedAt: new Date().toISOString(), local: true };
    }
    return { name, url: `https://github.com/o/${name}`, path: p, description: 'e2e', defaultBranch: 'main', addedAt: new Date().toISOString() };
  });
  if (repoRows.length) fs.writeFileSync(path.join(home, 'data', 'state.json'), JSON.stringify({ repos: repoRows }));

  // Files a test wants in place before the app starts, by their path under the home folder (a state file, a backup);
  // one that names the home folder is a function of it.
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true });
    fs.writeFileSync(path.join(home, rel), typeof text === 'function' ? text(home) : text);
  }

  // The app takes a port itself and says which in its log. One chosen for it could be taken by another flow's app before it
  // starts, and this flow would then drive that app (T-0896).
  if (shared && (!share || shared.child.exitCode !== null || shared.child.signalCode !== null)) await endShared();
  const again = shared;
  const appLog = again ? again.log : path.join(dir, 'app.log');
  /** Where this app's start and this flow begin in the log. */
  let logFrom = 0;
  const flowFrom = again ? fs.statSync(appLog).size : 0;
  /** Says on an error of a launch where its logs are (copyLogs), and keeps what Electron printed, as the folder goes. */
  const withLogs = (e, said = printed()) => Object.defineProperty(Object.assign(e, { dir, home }), 'printed', { value: said });
  const printed = () => { try { return fs.readFileSync(appLog).subarray(flowFrom).toString(); } catch { return ''; } };
  const pageList = async (signal) => {
    const port = fs.readFileSync(appLog).subarray(logFrom).toString().match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)?.[1];
    if (!port) throw new Error('The app has not said its DevTools port yet.');
    return (await fetch(`http://127.0.0.1:${port}/json`, { signal })).json();
  };
  // The same profile each time, so restart() brings back the app a user would find after quitting it.
  const cmd = appCommand();
  const startApp = (more = null) => {
    const log = fs.openSync(appLog, 'a');
    if (!more) logFrom = fs.fstatSync(log).size;
    // Chromium holds back the page of a hidden window as background work: on a busy PC it then hardly runs, and a
    // start took several times as long (T-0857). A parked window draws only while Windows does not count it as covered
    // (T-0896).
    return spawn(cmd.file, [...cmd.args, ...(more ?? ['--remote-debugging-port=0']), '--hidden', '--disable-renderer-backgrounding', ...(PARKS && place === 'parked' ? DRAWN : []), ...args], {
      cwd: root, stdio: ['ignore', log, log, ...TIED],
      env: { ...launchEnv, ...(share ? { OMA_E2E_SHARED: pathToFileURL(builtApp()).href } : {}) },
    });
  };
  const launchEnv = {
    ...appEnv(), OMA_FAKE_AGENT: '1', OMA_DATA_DIR: data, OMA_GH_STUB: path.join(here, 'gh-stub.mjs'), OMA_E2E_GH: ghFile, ELECTRON_ENABLE_LOGGING: '1', ...(PARKS && place === 'parked' ? { OMA_E2E_PARKED: '1' } : {}), ...env,
    NODE_OPTIONS: nodeOptions(share ? `--require "${path.join(here, 'sharedApp.cjs').replaceAll('\\', '/')}" ${process.env.NODE_OPTIONS ?? ''}` : env.NODE_OPTIONS),
  };
  let child;
  /** The app that several flows use could not be made new: this flow gets another one. */
  const anew = async (why) => {
    // In the run's own output too (againLines), or every flow could end up with a process of its own unseen.
    console.log(`${AGAIN} the app that several flows use could not be made new after "${again.last}", a new one takes over: ${why}`);
    try { ws?.close(); } catch { /* closed */ }
    await endShared();
    await removeDir(dir);
    return startOnce(opts, share);
  };
  let ws;
  if (again) {
    try {
      await again.ended;
      await askShared(again, 'start', { env: launchEnv });
    } catch (e) { return anew(e.message); }
    child = again.child;
  } else {
    child = startApp();
    if (share) shared = { child, log: appLog, asked: 0, dirs: [], ended: null, last: '' };
  }
  /** Ends the app and waits until it is gone, for a few seconds at most; a quit that hangs is ended for good. */
  const endApp = () => new Promise((r) => {
    // This app, not whichever one `child` names by the time the timer fires (restart() starts the next at once).
    const c = child;
    if (c.exitCode !== null || c.signalCode !== null) { r(); return; }
    const hung = setTimeout(() => { c.kill('SIGKILL'); r(); }, 3000);
    c.once('exit', () => { clearTimeout(hung); r(); });
    c.kill();
  }).then(() => {
    // A gh stand-in ends with the app that ran it; one ended in the middle of a call leaves its lock (T-0674).
    fs.rmSync(`${ghFile}.lock`, { recursive: true, force: true });
  });
  /**
   * Ends the app for another start on its profile. A killed app and its processes can take many seconds to
   * end on a busy PC, and one started before that does not get the profile's lock (T-0895).
   */
  let stopped = false;
  const endForNext = async () => {
    await endApp();
    const c = child;
    asked.set('gone', 'the ended app to be gone');
    await waitFor(async () => (c.exitCode !== null || c.signalCode !== null) && !fs.existsSync(path.join(data, 'lockfile')), 'The ended app gone, with its profile free', GONE_MS).finally(() => asked.delete('gone'));
    // The flow ran out of time meanwhile: nothing would end an app started now.
    if (stopped) throw new Error('The flow is over.');
    // A gh stand-in it left behind may have made its lock again meanwhile.
    fs.rmSync(`${ghFile}.lock`, { recursive: true, force: true });
  };

  /** Ends an app that did not come up, and the error that says why; `hung` on it asks for one more start. */
  const gaveUp = async (what, page, slowest) => {
    const hung = hungAtStart({ ended: child.exitCode !== null || child.signalCode !== null, page });
    const report = hangReport({ page, slowest, load: await pcLoad() });
    try { ws?.close(); } catch { /* closed */ }
    child.kill('SIGKILL');
    await endApp();
    const said = printed();
    if (share) await endShared();
    const log = said.trim();
    return withLogs(Object.assign(new Error(`${what}\n${report}\nApp log: ${log.slice(-3000)}`), hung ? { hung: `${report}\nApp log: ${log.slice(-600)}` } : {}), said);
  };
  const deadline = Date.now() + OPEN_MS;
  for (;;) {
    // Each step with a limit: an app whose main thread stands still takes the call and does not answer it.
    try {
      const pages = await pageList(AbortSignal.timeout(ANSWER_MS));
      const page = pages.find((p) => p.type === 'page' && p.url.endsWith('index.html'));
      if (page) {
        const next = ws = new WebSocket(page.webSocketDebuggerUrl);
        await within(new Promise((r, j) => { next.addEventListener('open', r); next.addEventListener('error', j); }), ANSWER_MS, 'the page');
        break;
      }
    } catch { try { ws?.close(); } catch { /* closed */ } /* not up yet */ }
    if (Date.now() > deadline) throw await gaveUp(`The app did not open its page in ${OPEN_MS} ms.`, null, null);
    // The window of an app that runs already is there in a moment.
    await sleep(again ? 50 : 250);
  }
  let id = 0;
  const waiting = new Map();
  // Who waits for a DevTools event (nextEvent).
  const listeners = new Set();
  const onMessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } else if (m.method) for (const l of [...listeners]) l(m);
  };
  ws.addEventListener('message', onMessage);
  // What each call still waiting asks, for the message when a flow runs out of time.
  const asked = new Map();
  const send = (method, params = {}) => {
    const i = ++id;
    const answer = new Promise((r) => { waiting.set(i, (m) => { asked.delete(i); r(m); }); asked.set(i, method === 'Runtime.evaluate' ? `evaluate ${String(params.expression).slice(0, 160)}` : method); ws.send(JSON.stringify({ id: i, method, params })); });
    // A move or a wheel is answered once the page has taken it, which it does with a frame, and a hidden window draws
    // none for a while (a macOS runner's never did: a hover waited for its answer until the flow's time ran out). The
    // input is with the browser by then, so the wait goes on without the answer; what the page shows decides.
    // (A key, a press or a release is answered without a frame: those still wait.)
    if (!(method === 'Input.dispatchMouseEvent' && (params.type === 'mouseMoved' || params.type === 'mouseWheel'))) return answer;
    let late;
    return Promise.race([answer, new Promise((r) => {
      late = setTimeout(() => { asked.delete(i); console.warn(`e2e: no answer to ${params.type} in ${INPUT_ANSWER_MS} ms; going on`); r({ late: true }); }, INPUT_ANSWER_MS);
    })]).finally(() => clearTimeout(late));
  };

  /** Evaluates an expression (or the body of an async function when it has `await` or `return`) in the page. */
  async function evaluate(js) {
    const expression = /\b(await|return)\b/.test(js) ? `(async () => { ${js} })()` : js;
    const m = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (m.result?.exceptionDetails) throw new Error(`In the page: ${m.result.exceptionDetails.exception?.description ?? m.result.exceptionDetails.text}\n${js}`);
    return m.result?.result?.value;
  }

  /**
   * A picture of the window. A capture waits for the window's next frame, and a hidden window with nothing new to
   * show makes none (a state update draws only the panels that changed, decision 216): the page changes for two
   * frames after the request, so one comes.
   */
  async function capture(params = {}) {
    const shot = send('Page.captureScreenshot', { format: 'png', ...params });
    await evaluate("document.body.style.opacity = '0.999'; requestAnimationFrame(() => requestAnimationFrame(() => { document.body.style.opacity = ''; })); 1").catch(() => {});
    return shot;
  }

  /**
   * Waits until the expression is truthy in the page and returns its value. `show`, a page expression, says what the
   * failure message shows of the page (the sidebars by default).
   */
  async function until(js, what = js, timeoutMs = 20_000, show = "document.querySelector('#side')?.innerText + ' | ' + (document.querySelector('.inspector:not([hidden])')?.innerText ?? '').slice(0, 600)") {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const v = await evaluate(js);
      if (v) return v;
      if (Date.now() > end) {
        const state = await evaluate(show).catch((x) => `(could not read: ${x.message})`);
        throw new Error(`Timed out after ${timeoutMs} ms waiting for: ${what}\nOn screen: ${state}`);
      }
      await sleep(150);
    }
  }

  /** A second page of the app (the quick message box), with the same ways of driving it. */
  let quick = null;
  async function attach(url) {
    const sock = new WebSocket(url);
    await new Promise((r, j) => { sock.addEventListener('open', r); sock.addEventListener('error', j); });
    let n = 0;
    const open = new Map();
    sock.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && open.has(m.id)) { open.get(m.id)(m); open.delete(m.id); } });
    const ask = (method, params = {}) => new Promise((r) => { const i = ++n; open.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
    const run = async (js) => {
      const expression = /\b(await|return)\b/.test(js) ? `(async () => { ${js} })()` : js;
      const m = await ask('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (m.result?.exceptionDetails) throw new Error(`In the page: ${m.result.exceptionDetails.exception?.description ?? m.result.exceptionDetails.text}\n${js}`);
      return m.result?.result?.value;
    };
    return {
      evaluate: run,
      async until(js, what = js, timeoutMs = 15_000) {
        const end = Date.now() + timeoutMs;
        for (;;) {
          const v = await run(js);
          if (v) return v;
          if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`);
          await sleep(120);
        }
      },
      async shot(file) {
        const m = await ask('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(file, Buffer.from(m.result.data, 'base64'));
      },
      /** A raw DevTools protocol call on this page (a drop of files, for one). */
      cdp: ask,
      close: () => sock.close(),
    };
  }

  // The first state has arrived and the window is drawn. If it never is, the app must not be left running:
  // a child still alive keeps the test process from ending.
  let slowest = null;
  const drawn = async () => {
    const from = performance.now();
    const v = await evaluate("!!document.querySelector('#ins-tab-inbox')");
    slowest = Math.max(slowest ?? 0, Math.round(performance.now() - from));
    return v;
  };
  try {
    await within(waitFor(drawn, 'the main window', startMs), startMs + ANSWER_MS, 'the main window');
  } catch (e) {
    throw await gaveUp(e.message, await within(evaluate(PAGE_STATE), ANSWER_MS, 'the page').catch(() => null), slowest);
  }
  // The window of an app used again drew nothing from its start, once in some thousand flows: each wait for a frame then
  // takes the flow's whole time.
  if (again && PARKS && !(await within(evaluate('return await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))));'), ANSWER_MS, 'a frame').catch(() => false))) return anew('its window draws nothing');
  // On a screen too small for the window's default size (a CI screen narrower than 1100), the page is made as wide
  // as that size, or the right sidebar would start as a closed drawer (I1). A wide screen keeps the real width.
  // Its height stays the window's own, so the pointer still reaches the bottom of the page. Here too, a failure
  // stops the app before it is reported.
  let buttonsW = null;
  try {
    await widen();
  } catch (e) {
    try { ws.close(); } catch { /* closed */ }
    child.kill('SIGKILL');
    throw withLogs(e);
  }

  // After a restart (`resize: false`) the window keeps the place it opened at, which a flow checks: only the page is widened.
  async function widen({ resize = true } = {}) {
    // The window buttons' width beside the title bar area, with the page as the window lays it out (none on the left on a Mac).
    buttonsW = await evaluate('const o = navigator.windowControlsOverlay; return o?.visible ? Math.round(innerWidth - o.getTitlebarAreaRect().right) : null;');
    await evaluate(PROBE);
    if (await evaluate('window.innerWidth') < 1100) {
      const before = await evaluate('__e2e.resized');
      const height = await evaluate('window.innerHeight');
      if (resize) await pageSize(1320, height);
      else await send('Emulation.setDeviceMetricsOverride', { width: 1320, height, deviceScaleFactor: 1, mobile: false });
      // A window off screen may lay the page out and send its resize event only with an input after the change, and
      // that event closes a tooltip and cancels one about to show: moves over an empty corner of the window until the
      // page is at that width and has had the event, so it cannot land in the middle of the flow.
      const ready = `document.querySelector('#win').clientWidth === 1320 && !document.querySelector('#win').classList.contains('ins-over') && __e2e.resized > ${before} && __e2e.resizedTo?.startsWith('1320x')`;
      for (let i = 0; !(await evaluate(ready)); i++) {
        if (i === 400) throw new Error(`The page never reached the default width with its resize event: ${await evaluate("document.querySelector('#win').clientWidth + ' wide, ' + document.querySelector('#win').className + ', resize events: ' + __e2e.resized")}`);
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 3, y: 3 + (i % 2) });
        await sleep(50);
      }
    }
  }

  /**
   * Makes the page that size: the window too, not only the emulated page. On a screen smaller than that (a CI runner's
   * 1024×768), the window would stay smaller, and what follows the real window, the title bar area beside the window
   * buttons (styles.css --strip-end), would take the difference off the top bar's strip. That area does not follow a
   * window resized while the page is emulated, so the emulation is off until it has (the window buttons' width
   * beside it, measured at launch, is back).
   */
  async function pageSize(width, height) {
    await send('Emulation.clearDeviceMetricsOverride', {});
    await windowSize(width, height);
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  }

  /** Resizes the window (as far as the screen lets it) and waits for its page and its title bar area to follow. */
  async function windowSize(width, height) {
    const w = await evaluate(`return (await window.ide.call('e2e:window', { size: { width: ${width}, height: ${height} } }))?.content.width;`);
    if (w == null || buttonsW == null) return;
    // Not followed in time: left as it is, said in the log, as the strip may then be shorter than the page asks.
    await until(`const r = navigator.windowControlsOverlay.getTitlebarAreaRect(); return innerWidth === ${w} && Math.round(innerWidth - r.right) === ${buttonsW};`, 'the title bar area with the window', 5000)
      .catch(async (e) => console.warn(`The title bar area did not follow the window at ${w}px (buttons ${buttonsW}px): ${await evaluate('const r = navigator.windowControlsOverlay.getTitlebarAreaRect(); return innerWidth + "px wide, area " + r.x + "+" + r.width;').catch(() => e.message)}`));
  }

  /** The params of the next DevTools event by that name (Page.fileChooserOpened, for one). Ask before what sends it. */
  function nextEvent(method, what = method, timeoutMs = 20_000) {
    return new Promise((resolve, reject) => {
      const l = (m) => { if (m.method !== method) return; listeners.delete(l); clearTimeout(late); resolve(m.params); };
      const late = setTimeout(() => { listeners.delete(l); reject(new Error(`Timed out after ${timeoutMs} ms waiting for: ${what}`)); }, timeoutMs);
      listeners.add(l);
    });
  }

  /** Changes the gh stand-in's file (a PR, who is signed in) under the lock the stand-in takes. */
  async function ghEdit(change) {
    const lock = `${ghFile}.lock`;
    for (let i = 0; ; i++) {
      try { fs.mkdirSync(lock); break; } catch { if (i > 400) throw new Error('the gh stand-in lock was never free'); await sleep(15); }
    }
    try {
      const db = JSON.parse(fs.readFileSync(ghFile, 'utf8'));
      change(db);
      // Whole and renamed, as the stand-in writes it, so a reader never sees half of it.
      fs.writeFileSync(`${ghFile}.tmp`, JSON.stringify(db));
      fs.renameSync(`${ghFile}.tmp`, ghFile);
    } finally { fs.rmdirSync(lock); }
  }

  /** Before a press that answers: waits until the element's card is no longer one just shown (ui/decisionLock.ts data-fresh). */
  const cardReady = (el) => until(`!${el}?.closest('[data-fresh]')`, 'the decision card taking answers');
  const ANSWERS = ':is([data-action^="answer"], [data-action="dec-pick"], [data-action="dec-send"], [data-action="dec-part"])';
  const pressReady = (selector) => cardReady(`document.querySelector(${JSON.stringify(selector)})?.closest('${ANSWERS}')`);

  const ownOnly = (what) => { if (share) throw new Error(`${what} ends the app: give the flow one of its own with { own: true }.`); };

  const app = {
    dir, home, evaluate, until,
    /** What this flow's app printed so far (electron.log). */
    printed,
    /** Lets go of the app, as the end of the process that runs the tests does. */
    letGo() { ownOnly('letGo()'); child.disconnect(); },
    /** The DevTools calls not answered yet (the message of a flow out of time). */
    waitingFor: () => [...asked.values()],
    /** Says something to the Dispatcher, as typing in the chat does. */
    say: (text) => evaluate(`await window.ide.call('chat:send', ${JSON.stringify(text)}, []); return 1;`),
    /**
     * A click; one that answers a decision once its card takes answers (its first half second takes none, T-0629). Looked
     * at and clicked in one call: a card shown between two would drop the click (T-0895).
     */
    click: (selector) => until(`const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('No element: ' + ${JSON.stringify(selector)}); if (el.closest('${ANSWERS}')?.closest('[data-fresh]')) return 0; el.click(); return 1;`, 'the decision card taking answers'),
    state: () => evaluate("return await window.ide.call('state');"),
    capture,
    /** A raw DevTools protocol call (IME composition, for one). */
    cdp: send,
    nextEvent,
    /** Presses a key as the keyboard does (trusted events to the focused element; on a decision card as `click`). modifiers: 2 Ctrl, 4 Meta. */
    async key(code, key, vk, modifiers = 0) {
      if (!modifiers && /^(Enter|Digit|Key)/.test(code)) await cardReady('document.activeElement');
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key, windowsVirtualKeyCode: vk, modifiers });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk, modifiers });
    },
    /**
     * Presses a key in a page with a frame process of its own (an HTML file in the viewer, `urlPart` of its address):
     * the window's key events never reach it, so the key goes to the frame's own DevTools target.
     */
    async frameKey(urlPart, code, key, vk, modifiers = 0) {
      const t = (await pageList()).find((p) => p.type === 'iframe' && p.url.includes(urlPart));
      if (!t) throw new Error(`No frame at ${urlPart}`);
      const fws = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((r, j) => { fws.addEventListener('open', r); fws.addEventListener('error', j); });
      // A key that makes the window leave the page takes the frame away, sometimes before it answers: no answer comes then.
      const gone = new Promise((r) => { fws.addEventListener('close', r); });
      let n = 0;
      const call = (params) => Promise.race([gone, new Promise((r) => {
        const i = ++n;
        const on = (e) => { if (JSON.parse(e.data).id === i) { fws.removeEventListener('message', on); r(); } };
        fws.addEventListener('message', on);
        fws.send(JSON.stringify({ id: i, method: 'Input.dispatchKeyEvent', params: { code, key, windowsVirtualKeyCode: vk, modifiers, ...params } }));
      })]);
      try { await call({ type: 'rawKeyDown' }); await call({ type: 'keyUp' }); } finally { fws.close(); }
    },
    /** Rests the pointer on an element, or on a point of the window, as the mouse does (trusted events, :hover included). */
    async hover(selector) {
      const p = typeof selector !== 'string' ? selector : await evaluate(`const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('No element: ' + ${JSON.stringify(selector)}); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };`);
      const x = Math.round(p.x), y = Math.round(p.y);
      await evaluate(PROBE);
      // A window that has just opened takes a move late or not at all: send it until the page has the pointer there
      // and has handed the element its mouseover (what the tooltip starts from).
      for (let i = 0; ; i++) {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        const end = Date.now() + 1500;
        while (Date.now() < end) {
          // The innermost hovered element is the one at the point: an ancestor of where the pointer was is hovered too.
          if (await evaluate(`const el = document.elementFromPoint(${x}, ${y}); return !!el && el.matches(':hover') && !el.querySelector(':hover') && __e2e.over === el;`)) return;
          await sleep(50);
        }
        if (i === 5) {
          const seen = await evaluate(`const el = document.elementFromPoint(${x}, ${y}); const d = (n) => n ? n.tagName + (n.id ? '#' + n.id : '') + '.' + String(n.className?.baseVal ?? n.className ?? '').split(' ').join('.') : 'none'; return 'at the point ' + d(el) + (el?.matches(':hover') ? ' (hovered)' : '') + ', last mouseover on ' + d(__e2e.over);`).catch(() => '');
          throw new Error(`The pointer did not reach ${JSON.stringify(selector)} at ${x},${y}: ${seen}`);
        }
        // A move a pixel aside, so the next one is a change the page cannot drop.
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x > 1 ? x - 1 : x + 1, y });
      }
    },
    /**
     * Presses the mouse on an element, moves it by (dx, dy) in `steps` moves `ms` apart, and lets go (trusted events),
     * as a drag does. `hold` keeps the button down and returns { x, y } to look at the row mid-drag; `release` lets go.
     * `ready`, a page expression, is waited for before letting go (or returning), moving again if the page has not
     * seen the moves yet.
     */
    async drag(selector, dx, { dy = 0, steps = 3, ms = 16, hold = false, ready = null } = {}) {
      // The pointer rests on the element first, and the press waits until the element stays where it was measured and
      // is the one at that point: a list can still shift as the pointer arrives (a macOS runner moved a row by 15px).
      const where = () => evaluate(`const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('No element: ' + ${JSON.stringify(selector)}); const r = el.getBoundingClientRect(); const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2); return { x, y, hit: !!document.elementFromPoint(x, y)?.closest(${JSON.stringify(selector)}) };`);
      await evaluate(PROBE);
      // Like `press`, a row below its list's fold is scrolled in first (a tall decision card can push it there).
      await evaluate(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'nearest' }); return 1;`);
      let p = await where();
      for (let i = 0; ; i++) {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
        await sleep(100);
        const q = await where();
        if (q.hit && q.x === p.x && q.y === p.y) break;
        if (i === 40) throw new Error(`The press for ${selector} would land on another element`);
        p = q;
      }
      const x0 = p.x, y0 = p.y;
      // What the page saw of the drag, for the message when it never gets there.
      if (ready) await evaluate(`if (!window.__drag) { window.__drag = []; for (const t of ['pointerdown', 'scroll', 'click', 'focusin', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'dragstart', 'mousedown', 'mousemove']) window.addEventListener(t, (e) => { window.__drag.push([t, Math.round(e.clientX), e.button, e.buttons, e.pointerType ?? '', e.isPrimary ?? '', e.ctrlKey, String(e.target?.className ?? '').slice(0, 24), Math.round(e.clientY), e.defaultPrevented].join(' ')); }, true); } window.__drag.length = 0; return 1;`);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= steps; i++) {
        await sleep(ms);
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x0 + (dx * i) / steps), y: Math.round(y0 + (dy * i) / steps), button: 'left', buttons: 1 });
      }
      const at = { x: Math.round(x0 + dx), y: Math.round(y0 + dy) };
      // A window that is not on screen hands moves to the page only when it draws a frame, which can be late (macOS
      // runners draw none for a while): while `ready` is not true yet, move again, ending where the drag ends.
      if (ready) {
        for (const end = Date.now() + 8000; !(await evaluate(`return !!(${ready});`)); ) {
          if (Date.now() > end) throw new Error(`The drag on ${selector} never reached: ${ready} | ${await evaluate('return (window.__drag ?? []).filter((x, i, all) => i < 12 || i >= all.length - 4).join(" / ") + " / scroll " + document.querySelector("#chat-ins .ins-list")?.scrollTop + " sel " + (document.querySelector("#chat-ins .sel, #chat-ins [aria-current=true]")?.className ?? "-") + " rowTop " + Math.round(document.querySelector("#chat-ins .res")?.getBoundingClientRect().top) + " / row: " + (document.querySelector(".swiping")?.className ?? "no .swiping");')}`);
          await sleep(100);
          await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x + (dx < 0 ? 1 : -1), y: at.y, button: 'left', buttons: 1 });
          await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at, button: 'left', buttons: 1 });
        }
      }
      if (!hold) await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button: 'left', buttons: 0, clickCount: 1 });
      // A held drag rests before it is let go, so the last moves (the ones made again above, a pixel apart in a
      // moment) are not taken for a flick: it returns once 150 ms have passed in the page since the page got the last
      // move, however late the moves reached it.
      else await until('performance.now() - __e2e.movedAt >= 150', `the drag on ${selector} at rest`, 10_000);
      return at;
    },
    release: (at) => send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button: 'left', buttons: 0, clickCount: 1 }),
    /**
     * Presses and lets go of a mouse button on an element without moving (trusted events), as a click does: unlike
     * `click`, the page gets the mousedown and mouseup too, and what they do to the selection. `button: 'right'` asks
     * for the element's menu.
     */
    async press(selector, { button = 'left' } = {}) {
      await pressReady(selector);
      // One that something covers or that still moves (a tray growing up) is waited for, as a person would.
      const spot = `const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('No element: ' + ${JSON.stringify(selector)}); el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);`;
      await until(`${spot} const was = window.__spot; window.__spot = [x, y].join(); return was === window.__spot && !!document.elementFromPoint(x, y)?.closest(${JSON.stringify(selector)});`, `${selector} still and not covered`);
      const p = await evaluate(`${spot} delete window.__spot; return { x, y };`);
      const at = { x: p.x, y: p.y, button, clickCount: 1 };
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, buttons: button === 'right' ? 2 : 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, buttons: 0 });
    },
    /** Sets the page's size, as resizing the window does. */
    async size(width, height = 900) {
      await evaluate(PROBE);
      const { same, n } = await evaluate(`return { same: innerWidth === ${width} && innerHeight === ${height}, n: __e2e.resized };`);
      if (!same) await pageSize(width, height);
      await until(`window.innerWidth === ${width} && window.innerHeight === ${height}`, `the page at ${width}×${height}`);
      // The layout follows the resize event, which comes with the page's next frame: the one at this size, as the
      // window passes through others on its way. A window off screen may draw that frame only at its next input (which
      // brings the event); the wait for it is then given up without a failure, as no input is made here (it would move
      // the pointer under the test).
      if (!same) await until(`__e2e.resized > ${n} && __e2e.resizedTo === '${width}x${height}'`, 'the resize event', 3000).catch(() => {});
    },
    workerLog: (wid) => evaluate(`return (await window.ide.call('worker:log', ${JSON.stringify(wid)})).items.map((x) => x.text).join('\\n');`),
    gh: () => JSON.parse(fs.readFileSync(ghFile, 'utf8')),
    /** Changes one PR in the stand-in's file (CI, review, conflicts), under the lock the stand-in takes. */
    ghPr: (url, fields) => ghEdit((db) => { db.prs[url] = { state: 'OPEN', mergeable: 'MERGEABLE', reviewDecision: 'APPROVED', checks: [], ...db.prs[url], ...fields }; }),
    /** Changes the stand-in's file: `change` gets its contents to change in place. */
    ghEdit,
    /** Saves a picture of the window, for looking at a screen while writing a test. */
    async shot(file, width = 1440, height = 900) {
      await pageSize(width, height);
      await until(`window.innerWidth === ${width} && window.innerHeight === ${height}`, `the page at ${width}×${height}`);
      const m = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(m.result.data, 'base64'));
    },
    /**
     * Keeps what the window shows in `out` after a failure: a picture, the page's DOM, the error and the app's logs.
     * Each part is on its own, with a time limit, so a window that stopped answering still leaves its logs.
     */
    async keep(out, err) {
      fs.mkdirSync(out, { recursive: true });
      fs.writeFileSync(path.join(out, 'error.txt'), String(err?.stack ?? err));
      try {
        const m = await within(capture(), 10_000, 'the screenshot');
        if (m.result?.data) fs.writeFileSync(path.join(out, 'screenshot.png'), Buffer.from(m.result.data, 'base64'));
      } catch (e) { fs.writeFileSync(path.join(out, 'screenshot.txt'), String(e.message)); }
      try {
        fs.writeFileSync(path.join(out, 'page.html'), await within(evaluate('document.documentElement.outerHTML'), 10_000, 'the page'));
      } catch (e) { fs.writeFileSync(path.join(out, 'page.txt'), String(e.message)); }
      copyLogs(home, printed(), out);
      return out;
    },
    /**
     * Opens the quick message box the way a launcher would: a second launch with --quick, which the running app
     * takes over. Returns the box's own page to evaluate in, wait on and take a picture of.
     */
    async openQuick() {
      const env = { ...appEnv(), OMA_FAKE_AGENT: '1', OMA_DATA_DIR: data, OMA_GH_STUB: path.join(here, 'gh-stub.mjs'), OMA_E2E_GH: ghFile, NODE_OPTIONS: nodeOptions() };
      const second = spawn(electron, ['.', '--quick'], { cwd: root, stdio: ['ignore', 'ignore', 'ignore', ...TIED], env });
      await new Promise((r) => { second.once('exit', r); setTimeout(() => { second.kill('SIGKILL'); r(); }, 15_000); });
      const end = Date.now() + 15_000;
      for (;;) {
        const pages = await pageList();
        const page = pages.find((p) => p.type === 'page' && p.url.endsWith('quick.html'));
        if (page) { quick = await attach(page.webSocketDebuggerUrl); break; }
        if (Date.now() > end) throw new Error('The quick message box did not open.');
        await sleep(200);
      }
      await quick.until("!!document.getElementById('q') && document.getElementById('q').placeholder !== ''", 'the quick box with its texts');
      return quick;
    },
    /**
     * Drives the window's page again after it was replaced (it died and the app loaded it again): connects to the
     * page that answers and waits until `ready` is true there (by default, until it has drawn the window).
     */
    async reconnect(ready = "!!document.querySelector('#ins-tab-inbox')", timeoutMs = 20_000) {
      for (const p of waiting.values()) p({});
      waiting.clear();
      try { ws.close(); } catch { /* closed */ }
      const end = Date.now() + timeoutMs;
      for (;;) {
        try {
          const pages = await pageList();
          const page = pages.find((p) => p.type === 'page' && p.url.endsWith('index.html'));
          if (page) {
            try { ws.close(); } catch { /* closed */ }
            // Held as `ws` at once, so a socket that never opens is closed by the next try or by stop().
            const next = ws = new WebSocket(page.webSocketDebuggerUrl);
            await new Promise((r, j) => { next.addEventListener('open', r); next.addEventListener('error', j); });
            next.addEventListener('message', onMessage);
            if (await Promise.race([evaluate(`return !!(${ready});`), sleep(2000).then(() => false)]).catch(() => false)) return;
          }
        } catch { /* not back yet */ }
        if (Date.now() > end) throw new Error('The window did not come back.');
        await sleep(250);
      }
    },
    /**
     * Ends the app and starts it again on the same profile, as quitting and opening it does, then drives the new
     * window once it is drawn. What the app saved is what it finds; wait for it on disk before calling this.
     */
    async restart() {
      ownOnly('restart()');
      try { quick?.close(); } catch { /* closed */ }
      quick = null;
      await endForNext();
      child = startApp();
      try {
        await app.reconnect(undefined, 40_000);
        await widen({ resize: false });
      } catch (e) {
        // As at launch: a new app that never came up is not left running.
        child.kill('SIGKILL');
        throw withLogs(e);
      }
    },
    /**
     * Runs the app once more with other arguments, for a start that does its work and quits by itself
     * (`--state-v1`), and gives its exit code. The app is ended first unless `beside` asks for it to stay, as when
     * someone starts it a second time; restart() opens it again afterwards.
     */
    async once(more, { beside = false } = {}) {
      if (!beside) {
        ownOnly('once()');
        try { quick?.close(); } catch { /* closed */ }
        quick = null;
        await endForNext();
      }
      const c = startApp(more);
      return new Promise((done, fail) => {
        const hung = setTimeout(() => { c.kill('SIGKILL'); fail(withLogs(new Error(`The app started with ${more.join(' ')} did not quit.`))); }, 30_000);
        c.once('exit', (code) => { clearTimeout(hung); done(code); });
      });
    },
    /** Ends this flow's use of the app and starts the next one's: for the flow about an app used again. */
    async next(opts = {}) {
      await app.stop();
      return launchIn(opts, share);
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      try { quick?.close(); } catch { /* closed */ }
      try { ws.close(); } catch { /* closed */ }
      if (share && shared) {
        // What the flow made is ended now, while the next one makes its folders; a failure there is that one's to see.
        shared.dirs.push(dir);
        shared.ended = askShared(shared, 'end');
        shared.ended.catch(() => {});
        return;
      }
      // A quit that hangs is ended for good, so nothing outlives the test.
      await endApp();
      await removeDir(dir);
    },
  };
  return app;
}
