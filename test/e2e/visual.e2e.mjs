// Screen comparison: the main screens (chat, the same with the left sidebar as a rail, Workers, Notifications, the
// board, settings, palette) in the dark and the light theme,
// drawn with fake agents, fixed data and a stopped clock at a fixed size, against the pictures in test/e2e/visual/.
// Fonts draw differently on each system, so the pictures are of one system (BASE_OS) and the flows run only there;
// CI runs them as their own job (visual), and `npm run e2e` leaves them out. Run with `npm run e2e:visual`; after a change that is meant to change the
// look, write the pictures again with `npm run e2e:visual:update` and look at them in the PR: it writes only the pictures
// that differ, so the PR has only the screens that changed.
// A screen that differs leaves <screen>-expected.png, -actual.png and -diff.png (in red) in test-results/visual/;
// one with no picture yet leaves <screen>-new.png there. Each theme's flow leaves <theme>.started when the file loads
// and <theme>.compared once every screen was looked at: the merge queue's check reads a run that stopped half-way by them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { flow, failuresDir } from './harness.mjs';
import { compare, decode, encode } from './png.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE_DIR = path.join(here, 'visual');
const OUT_DIR = path.join(path.dirname(failuresDir), 'visual');
const BASE_OS = 'win32';
const UPDATE = process.execArgv.includes('--test-update-snapshots');
const W = 1280, H = 800;
// When the data is made (the main process's clock, test/e2e/still.cjs) and when the window looks at it: an hour later.
const MADE_AT = '2026-03-02T09:00:00Z';
const SEEN_AT = Date.parse(MADE_AT) + 3600e3;
// A pixel differs when a channel is more than THRESHOLD apart; a screen differs when more than MAX_SHARE of it does.
const THRESHOLD = 8;
const MAX_SHARE = 0.0005;

// Before the window's own scripts: the window's clock stands at SEEN_AT, nothing moves (animations, transitions, the
// caret), and what every release changes (the version in Settings) is not drawn. The toolbar keeps clear of the caption
// buttons by the real window's size, which the screen it is on limits (the CI runner's is smaller than the pictures), so
// it keeps the 150px they take at 100%. A repository's path ends in the run's own random folder name, which took one more
// line in some runs and moved all below it: it stays on one (T-0628).
const FREEZE = `(() => {
  const Real = Date;
  class Seen extends Real { constructor(...a) { if (a.length) super(...a); else super(${SEEN_AT}); } static now() { return ${SEEN_AT}; } }
  globalThis.Date = Seen;
  const css = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; } #ver-n, #set-ver-v { visibility: hidden; } .toolbar { padding-right: 150px !important; } #repo-ins [data-action="reveal"] { display: block; overflow: hidden; white-space: nowrap; }';
  const add = () => { const s = document.createElement('style'); s.id = 'e2e-still'; s.textContent = css; document.head.append(s); };
  if (document.head) add(); else document.addEventListener('DOMContentLoaded', add, { once: true });
})();`;

/** Makes the window still and the size of the pictures, then loads it again so its scripts start on the stopped clock. */
async function freeze(app) {
  await app.cdp('Page.enable');
  await app.cdp('Page.addScriptToEvaluateOnNewDocument', { source: FREEZE });
  await app.cdp('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  // Focused, whichever window has the focus on the desktop.
  await app.cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await app.cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await app.cdp('Page.reload', { ignoreCache: true });
  await app.until(`!!document.querySelector('#ins-tab-inbox') && !!document.getElementById('e2e-still') && window.innerWidth === ${W} && window.innerHeight === ${H} && Date.now() === ${SEEN_AT}`, `the still window at ${W}×${H}`);
}

/** Gives up on a promise after `ms`, so a window that stops answering cannot hold the run. */
const within = (p, ms, what) => {
  let timer;
  return Promise.race([p, new Promise((_, j) => { timer = setTimeout(() => j(new Error(`${what}: no answer in ${ms} ms`)), ms); })]).finally(() => clearTimeout(timer));
};

/** Compares what the page shows (all of it, or the element `clip` names) with its picture, once the fonts are in. */
async function look(app, name, misses, clip = null) {
  // A scroll a moment ago (the thread kept at its end as the composer's tray grew) shows a bar that fades after a while.
  await app.until("!document.querySelector('.sb-on')", 'the scroll bars faded');
  // Three frames: what the strip's observers put off to their next frame (the view tabs' fit, then the chip's) is drawn.
  const area = await app.evaluate(`await document.fonts.ready;
    for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    const r =${clip ? `document.querySelector(${JSON.stringify(clip)}).getBoundingClientRect()` : 'null'};
    return r && { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height), scale: 1 };`);
  const m = await within(app.cdp('Page.captureScreenshot', { format: 'png', ...(area ? { clip: area } : {}) }), 20_000, `the picture of ${name}`);
  const png = Buffer.from(m.result.data, 'base64');
  const file = path.join(BASE_DIR, `${name}.png`);
  const write = () => { fs.mkdirSync(BASE_DIR, { recursive: true }); fs.writeFileSync(file, png); };
  if (!fs.existsSync(file)) {
    write();
    if (UPDATE) return;
    // A copy beside the pictures that differ: the merge queue's check tells a new screen from a failed run by it (T-0569).
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_DIR, `${name}-new.png`), png);
    misses.push(`${name}: no picture yet; wrote ${path.relative(process.cwd(), file)}`);
    return;
  }
  const expected = decode(fs.readFileSync(file)), actual = decode(png);
  const { size, differ, diff } = compare(expected, actual, THRESHOLD);
  const allowed = Math.floor(expected.w * expected.h * MAX_SHARE);
  if (size && differ <= allowed) return;
  // An update writes only a screen that differs: the same screen drawn again is a few pixels off, and a PR would
  // otherwise carry every picture (T-0321).
  if (UPDATE) { write(); return; }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.copyFileSync(file, path.join(OUT_DIR, `${name}-expected.png`));
  fs.writeFileSync(path.join(OUT_DIR, `${name}-actual.png`), png);
  if (diff) fs.writeFileSync(path.join(OUT_DIR, `${name}-diff.png`), encode(diff));
  misses.push(size ? `${name}: ${differ} pixels differ (${allowed} allowed)` : `${name}: ${actual.w}×${actual.h}, the picture is ${expected.w}×${expected.h}`);
}

for (const theme of ['dark', 'light']) {
  const opts = {
    settings: { theme },
    // A repository for the bot's picture (T-0317).
    repos: ['demo'],
    // The main process's clock almost stopped, and its window shown off the screen (test/e2e/still.cjs).
    env: { NODE_OPTIONS: `--require "${path.join(here, 'still.cjs').replaceAll('\\', '/')}"`, OMA_E2E_CLOCK: MADE_AT, OMA_E2E_OFFSCREEN: '1', TZ: 'UTC' },
    // Grey text smoothing, one pixel per point and drawing without the graphics card (whose rounded edges differ from
    // machine to machine), whatever the screen's own settings are, and a window off the screen that is drawn as if it
    // were in view.
    args: ['--disable-lcd-text', '--force-device-scale-factor=1', '--disable-gpu', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
      '--disable-background-timer-throttling', '--disable-features=CalculateNativeWinOcclusion'],
  };
  // A run that stops before its last screen says nothing of the ones after it (T-0569).
  const mark = (end) => path.join(OUT_DIR, `${theme}.${end}`);
  if (process.platform === BASE_OS && !UPDATE) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.rmSync(mark('compared'), { force: true });
    fs.writeFileSync(mark('started'), '');
  }
  const run = process.platform === BASE_OS ? flow : (name) => test.skip(`${name} (pictures are of ${BASE_OS})`);
  run(`the main screens look as they did, in the ${theme} theme`, opts, async (app) => {
    // A finished task with its result, and one waiting on a decision: something on every screen.
    await app.say(['Hello', '@fake task - Write the release notes', '@@fake result Wrote the release notes for 0.7.0.'].join('\n'));
    await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the first task done');
    // A task held for the user's go (T-0400): its row in the queue and its card on the board.
    await app.say(['@fake task - Update the changelog', '@@fake permission npm install left-pad', '@fake task - hold=1 Tidy the README', '@@fake result Tidied.'].join('\n'));
    await app.until("!!document.querySelector('#chat-tray .dec .kv dd.guess:not(.wait)')", 'the decision waiting, with its guessed reason');
    await app.until("!!document.querySelector('#side .q-row [data-action=\"queue-start\"]')", 'the held task in the queue');
    await freeze(app);
    // The pointer rests on an empty corner, wherever the runner's own cursor is: a chat line under it shows its ring
    // and buttons (a CI run had one on the line the tray's growth moved there).
    await app.hover({ x: 3, y: 3 });
    const misses = [];
    const shot = (screen, clip) => look(app, `${screen}-${theme}`, misses, clip);

    await app.until("document.querySelectorAll('#chat-thread .attach[data-task]').length >= 1", 'the chat with the result card');
    await shot('chat');

    // The same screen with the left sidebar as a rail: the button at its foot folds it and opens it again.
    await app.click('#side-toggle');
    await app.until("document.querySelector('#win').classList.contains('side-min')", 'the left sidebar as a rail');
    await shot('rail');
    await app.click('#side-toggle');
    await app.until("!document.querySelector('#win').classList.contains('side-min')", 'the left sidebar open again');

    await app.click('button[data-v="worker"]');
    await app.until("!!document.querySelector('#wk-list .wrow [data-action=\"select-worker\"]')", 'the Workers list');
    await app.click('#wk-list .wrow [data-action="select-worker"]');
    await app.until("!!document.querySelector('#ws-thread .bub')", 'the Worker conversation');
    await shot('workers');

    // The Inbox on its own: a picture of the right sidebar, where a small change is a larger share of the picture.
    await app.click('button[data-v="chat"]');
    // The Inbox is already the open tab, and pressing the open tab folds the sidebar (339): press it only when it is not.
    if (await app.evaluate("return document.querySelector('#ins-tab-inbox')?.getAttribute('aria-selected') !== 'true' || document.querySelector('#win').classList.contains('ins-min');"))
      await app.click('#ins-tab-inbox');
    await app.until("!document.querySelector('#win').classList.contains('ins-min')", 'the right sidebar open');
    await app.until("document.querySelectorAll('#chat-tray .dec, #chat-ins .res').length >= 2", 'the Inbox with a decision and a result');
    await shot('inbox', '#chat-ins');

    // The saved scripts with the new-script form: its folder button and Save on one line (T-0418).
    await app.click('#ins-tab-script');
    await app.until("!!document.querySelector('#chat-ins .script-f .sh-cwd')", 'the script form');
    await shot('scripts', '#chat-ins');
    await app.click('#ins-tab-inbox');
    await app.until("!!document.querySelector('#chat-ins .res')", 'the Inbox again');

    // The board (14A): the tasks in their columns, the left sidebar as a rail and no right one.
    await app.key('Digit6', '6', 54, process.platform === 'darwin' ? 4 : 2);
    await app.until("!document.getElementById('board-main').hidden && document.querySelectorAll('#board-main .bcard').length >= 2", 'the board');
    await shot('board');

    // The Monitor (T-0390): fixed fake readings, the figures, the chart and a row a group.
    await app.key('Digit7', '7', 55, process.platform === 'darwin' ? 4 : 2);
    await app.until("!document.getElementById('mon-main').hidden && !!document.querySelector('#mon-main .mtbl tbody.mgrp')", 'the Monitor');
    await shot('monitor');
    await app.click('button[data-v="chat"]');
    await app.until("!document.querySelector('#win').classList.contains('side-min')", 'the chat with the left sidebar open again');

    await app.click('[data-action="open-settings"]');
    await app.until("!!document.getElementById('set-q')?.offsetParent", 'the settings');
    await shot('settings');
    await app.key('Escape', 'Escape', 27);
    await app.until("!document.getElementById('set-q')?.offsetParent", 'the settings closed');

    await app.key('KeyK', 'k', 75, process.platform === 'darwin' ? 4 : 2);
    await app.until("document.activeElement?.id === 'cmdk-q'", 'the palette');
    await shot('palette');
    await app.key('Escape', 'Escape', 27);
    await app.until("document.activeElement?.id !== 'cmdk-q'", 'the palette closed');

    // Today (T-0581): the day's cards beside the tasks in progress, the one that waits with its answer button; then
    // its card unfolded under the row.
    await app.click('#side-sec-done');
    await app.until("document.getElementById('win').classList.contains('today-on') && !!document.querySelector('#today-main .tdy-note') && !document.querySelector('#today-main .tdy-busy') && !!document.querySelector('#today-main [data-action=\"today-unfold\"]') && (document.querySelector('#today-main .tdy-task .tdy-what b')?.textContent ?? '').startsWith('Update ')", 'the Today view, its summary and the change of its task written');
    await app.hover({ x: 3, y: 3 });
    await shot('today', '#today-main');
    await app.click('#today-main [data-action="today-unfold"]');
    await app.until("!!document.querySelector('#today-main .tdy-card-in .dec .kv dd.guess:not(.wait)')", 'the card under its row');
    await app.hover({ x: 3, y: 3 });
    await shot('today-unfold', '#today-main');
    await app.click('button[data-v="chat"]');
    await app.until("!document.getElementById('win').classList.contains('today-on')", 'the chat again');

    // A repository's after-merge script (T-0580): a script picked and waiting for the approval, then approved.
    const sid = await app.evaluate("return await window.ide.call('script:add', { name: 'Deploy preview', cmd: 'npm run build\\nnode scripts/deploy.mjs --preview', repo: 'demo' });");
    await app.click('#views button[data-v="repo"]');
    await app.until("!!document.querySelector('#repo-main [data-action=\"repo-select\"]')", 'the repository list');
    await app.click('#repo-main [data-action="repo-select"]');
    await app.until("!!document.querySelector('#repo-am [data-action=\"am-pick\"]')", 'the After merge section');
    // In view, and the scroll over: a scroll that moves its button closes the list.
    await app.evaluate("document.querySelector('#repo-am').scrollIntoView({ block: 'start' }); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return 1;");
    // The pane is drawn again as its lists load, which closes the script list: opened until the script is picked.
    await app.until(`if (document.querySelector('#repo-am')?.dataset.state === 'need') return true; const it = document.querySelector('.menu.pop [data-v="${sid}"]'); if (it) it.click(); else document.querySelector('#repo-am [data-action="am-pick"]')?.click(); return false;`, 'the script picked from the list');
    await app.until("document.querySelector('#repo-am')?.dataset.state === 'need'", 'the picked script waiting for the approval');
    // The rows that stand in for a list still being read are taller than an empty list, and move what is above them.
    await app.until("!document.querySelector('#repo-ins .skel')", "the repository's lists read");
    await app.evaluate("document.querySelector('#repo-am').scrollIntoView({ block: 'start' }); return 1;");
    await app.hover({ x: 3, y: 3 });
    await shot('after-merge', '#repo-ins');
    await app.click('#repo-am [data-action="am-approve"]');
    await app.until("document.querySelector('#repo-am')?.dataset.state === 'set'", 'the script approved');
    await app.evaluate("document.querySelector('#repo-am').scrollIntoView({ block: 'start' }); return 1;");
    await shot('after-merge-on', '#repo-ins');

    // A bot (T-0317): its home with a run planned, and the sidebar's Bots section beside it.
    await app.evaluate("await window.ide.call('bot:add', { name: 'release', repo: 'demo', job: 'Write the release notes.', permission: 'plan', telegram: true, template: 'release', triggers: [{ trigger: { kind: 'weekly', time: '15:00', day: 5 }, prompt: 'Prepare the release.', maxPerDay: null }, { trigger: { kind: 'ciFailed' }, prompt: 'Fix CI.', maxPerDay: 3 }] }); return 1;");
    await app.click('#views [data-v="bots"]');
    await app.until("document.querySelectorAll('#bots-main .bh-trig').length === 1 && !!document.querySelector('#bots-main .bh-sec[data-sec=\"planned\"] .row') && !!document.querySelector('#side-sec-bots .bot-row')", 'the bot home');
    await app.hover({ x: 3, y: 3 });
    await shot('bots');

    // A bot with a script (T-0321): its Script tab with the files, the version in use and its secret.
    const pkg = path.join(app.home, 'pkg-visual');
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(path.join(pkg, 'bot.json'), JSON.stringify({ script: 'collect.js', every: 30, cooldownMin: 60, secrets: ['DEMO_TOKEN'], ignore: ['at'] }));
    fs.writeFileSync(path.join(pkg, 'collect.js'), "console.log(JSON.stringify({ at: Date.now(), open: 3 }));\n");
    fs.writeFileSync(path.join(pkg, 'analyze.md'), 'Say which issues opened.');
    const id = await app.evaluate(`const b = await window.ide.call('bot:add', { name: 'issue-watch', repo: 'demo', job: 'Watch the open issues.', permission: 'auto', telegram: false, triggers: [] });
      await window.ide.call('bot:pause', b.id, true); await window.ide.call('e2e:watchInstall', b.id, ${JSON.stringify(pkg)}); return b.id;`);
    const row = `#bots-main [data-action="bot-open"][data-id="${id}"]`;
    await app.until(`!!document.querySelector(${JSON.stringify(row)})`, 'its row in the list');
    await app.click(row);
    await app.until(`document.querySelector('#bh-name')?.textContent === 'issue-watch' && !!document.querySelector('#bh-tabs [data-v="script"]')`, 'the bot with a script');
    await app.click('#bh-tabs [data-v="script"]');
    await app.until("!!document.querySelector('#bh-tab-script .bt-box') && document.querySelectorAll('#bt-vers + .bt-list .bt-li').length === 1", 'its Script tab');
    await app.hover({ x: 3, y: 3 });
    await shot('bots-script');

    // The Bots section folded (T-0408): a dot a bot, coloured by its next run (the weekly one is days off) or its pause.
    await app.click('#side-sec-bots [data-action="bots-fold"]');
    await app.until("document.querySelectorAll('#side-sec-bots .bot-fdot').length === 2", 'the folded dots');
    await app.hover({ x: 3, y: 3 });
    await shot('bots-fold', '#side-sec-bots');

    // The Monitor's usage tab (T-0578), last, as it adds an account: two tasks' cost, one over its budget, an account
    // with its figures and one with none; then the same in a narrow window.
    await app.evaluate(`await window.ide.call('settings:save', { taskBudgetUsd: 3, dayBudgetUsd: 10 });
      await window.ide.call('account:add', 'Team A', 'token', 'sk-ant-visual', 'team'); await window.ide.call('account:add', 'Team B', 'token', 'sk-ant-visual-2', 'team');
      const s = await window.ide.call('state');
      const ids = s.tasks.filter((x) => x.workerId).map((x) => x.id);
      await window.ide.call('e2e:spend', ids[0], 4.2); if (ids[1]) await window.ide.call('e2e:spend', ids[1], 1.5);
      await window.ide.call('e2e:usage', s.accounts[0].id, 62, new Date(Date.now() + 2.5 * 3600_000).toISOString(), 31, new Date(Date.now() + 80.5 * 3600_000).toISOString());
      return 1;`);
    await app.key('Digit7', '7', 55, process.platform === 'darwin' ? 4 : 2);
    await app.until("!document.getElementById('mon-main').hidden && !!document.querySelector('#mon-main .mon-tabs')", 'the Monitor again');
    await app.click('#mon-main [data-action="mon-tab"][data-v="usage"]');
    await app.until("!!document.querySelector('#mon-main [data-u=\"groups\"] tbody tr') && /62%/.test(document.querySelector('#mon-main [data-u=\"accounts\"]')?.textContent ?? '')", 'the usage tab with its figures');
    await app.hover({ x: 3, y: 3 });
    await shot('usage', '#mon-main');
    await app.cdp('Emulation.setDeviceMetricsOverride', { width: 900, height: H, deviceScaleFactor: 1, mobile: false });
    await app.until("window.innerWidth === 900 && document.getElementById('win').clientWidth === 900", 'the narrow window');
    await shot('usage-narrow', '#mon-main');

    if (!UPDATE) { fs.mkdirSync(OUT_DIR, { recursive: true }); fs.writeFileSync(mark('compared'), ''); }
    assert.deepEqual(misses, [], `Screens that look different; their pictures are in ${OUT_DIR}`);
  });
}
