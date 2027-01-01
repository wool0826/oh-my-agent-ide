// End-to-end flows for crashes (T-0098): the window's page dying and coming back, and what a run that did not quit
// leaves for the next start. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { flow, waitFor } from './harness.mjs';

flow('the window comes back with the same state after its page dies', {}, async (app) => {
  const marker = JSON.parse(fs.readFileSync(path.join(app.home, 'data', 'running.json'), 'utf8'));
  assert.equal(typeof marker.pid, 'number');
  assert.equal(await app.evaluate("return await window.ide.call('crash:lastRun');"), null);

  await app.say('@fake say Before the crash.');
  await app.until("document.querySelector('#chat-thread')?.innerText.includes('Before the crash.')", 'the reply before the crash');

  // The page's process dies (no answer comes for this call), and a page without this mark is the one loaded again.
  await app.evaluate('window.__beforeCrash = 1');
  void app.cdp('Page.crash').catch(() => {});
  await app.reconnect("!window.__beforeCrash && !!document.querySelector('#ins-tab-inbox')");
  await app.until("document.querySelector('#chat-thread')?.innerText.includes('Before the crash.')", 'the same chat after the page came back');
  await app.until(`return (await window.ide.call('diag:text')).includes('renderer crashed');`, 'the crash in the report');
});

flow('a run that did not quit is reported once at the next start, with the crash log in the report', {
  files: {
    'data/running.json': JSON.stringify({ pid: 1, startedAt: '2026-11-24T10:00:00.000Z', version: '0.0.0', crash: { at: '2026-11-24T10:05:00.000Z', message: 'Error: boom' } }),
    'data/crash.log': '2026-11-24T10:05:00.000Z exception Error: boom\n    at explode (main.js:1:1)\n',
  },
}, async (app) => {
  const last = await app.evaluate("return await window.ide.call('crash:lastRun');");
  assert.equal(last.startedAt, '2026-11-24T10:00:00.000Z');
  assert.equal(last.crash.message, 'Error: boom');
  // This run's own marker took the old one's place.
  assert.notEqual(JSON.parse(fs.readFileSync(path.join(app.home, 'data', 'running.json'), 'utf8')).pid, 1);
  const report = await app.evaluate("return await window.ide.call('diag:text');");
  assert.match(report, /\[crashes\]\n2026-11-24T10:05:00\.000Z exception Error: boom\n {4}at explode/);
});

const mainPid = (app) => JSON.parse(fs.readFileSync(path.join(app.home, 'data', 'running.json'), 'utf8')).pid;
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };

// Not with a packaged app, which takes none of what the harness puts in.
if (!process.env.OMA_E2E_APP) {
  flow('an app of the tests puts no icon in the tray and ends with the process that started it (T-0901)', { own: true }, async (app) => {
    // The app makes its icon as always, with the picture, the name and what is going on; the harness's Tray says so.
    await waitFor(() => /^e2e: tray: Oh My Agent IDE \| ./m.test(app.printed()), 'the tray icon told in the log');
    const pid = mainPid(app);
    assert.equal(gone(pid), false);
    app.letGo();
    await waitFor(() => gone(pid), 'the app gone');
  });

  flow('an app of the tests that would start itself again only ends, or nobody would end the new one (T-0901)', { own: true }, async (app) => {
    const pid = mainPid(app);
    // Not awaited: an app that goes first never answers.
    void app.evaluate("void window.ide.call('app:relaunch').catch(() => {}); return 1;").catch(() => {});
    await waitFor(() => gone(pid), 'the app gone');
    assert.match(app.printed(), /^e2e: not started again$/m);
  });
}

const held = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'oma-hold-')), 'pid');
flow('an app whose page hangs at start is ended and started once more (T-0857)', {
  startMs: 5000,
  env: { OMA_E2E_HOLD: held, NODE_OPTIONS: `--require "${fileURLToPath(new URL('hold-page.cjs', import.meta.url)).replaceAll('\\', '/')}"` },
}, async (app) => {
  const first = Number(fs.readFileSync(held, 'utf8'));
  assert.notEqual(JSON.parse(fs.readFileSync(path.join(app.home, 'data', 'running.json'), 'utf8')).pid, first);
  assert.throws(() => process.kill(first, 0), { code: 'ESRCH' }, 'the first app is gone');
});

flow('an app that a flow used is as new for the next one: chat, settings, page storage and programs are gone, its window where it was (T-0897)', { repos: ['demo'] }, async (app) => {
  const alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };
  const place = (a) => a.evaluate("const w = await window.ide.call('e2e:window', {}); return [w.shown, w.bounds, devicePixelRatio];");
  const window1 = await place(app);
  // A program that runs on, and what the page and the app keep.
  fs.writeFileSync(path.join(app.home, 'left.cjs'), "require('fs').writeFileSync('left.txt', String(process.pid)); setInterval(() => {}, 1000);");
  await app.evaluate("const i = document.querySelector('#chat-input'); i.focus(); i.value = '!node left.cjs'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#chat-form').requestSubmit(); return 1;");
  const file = path.join(app.home, 'left.txt');
  await waitFor(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8'), 'the program');
  const program = Number(fs.readFileSync(file, 'utf8'));
  await app.evaluate("localStorage.setItem('left', '1'); await window.ide.call('settings:save', { theme: 'light' }); return 1;");
  const first = mainPid(app);

  const next = await app.next();
  try {
    if (process.env.OMA_E2E_SHARE !== '0' && !process.env.OMA_E2E_APP) assert.equal(mainPid(next), first, 'the same process');
    const st = await next.state();
    assert.deepEqual([st.repos.length, st.tasks.length, st.settings.theme], [0, 0, 'dark']);
    assert.equal(await next.evaluate("document.querySelector('#chat-thread').innerText.includes('left.cjs')"), false);
    assert.deepEqual(await next.evaluate("return localStorage.getItem('left');"), null);
    // Drawn off the screen as the first one, not hidden (or it would draw a frame a second).
    assert.deepEqual(await place(next), window1);
    await waitFor(() => !alive(program), 'the program gone');
    assert.equal(await next.evaluate("return await window.ide.call('crash:lastRun');"), null);
    // The app drives on: a turn from the chat to its answer.
    await next.say('@fake say As new.');
    await next.until("document.querySelector('#chat-thread').innerText.includes('As new.')", 'the answer');
    assert.equal(fs.existsSync(path.join(next.home, 'data', 'crash.log')), false);
  } finally { await next.stop(); }
});
